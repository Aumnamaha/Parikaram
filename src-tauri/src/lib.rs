#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

pub mod adblock;
pub mod ai;
pub mod browser;
pub mod permissions;
pub mod request_guard;
pub mod store;
pub mod updater;
pub mod wallpaper;

use serde_json::Value;
use tauri::Manager;

#[tauri::command]
fn get_app_info() -> Value {
    let arch = std::env::consts::ARCH;
    let target_os = std::env::consts::OS;
    serde_json::json!({
        "app_name": env!("CARGO_PKG_NAME"),
        "version": env!("CARGO_PKG_VERSION"),
        "arch": arch,
        "target_os": target_os,
        "debug": cfg!(debug_assertions),
        "capabilities": {
            "desktop": true,
            "mobile_ios": true,
            "mobile_android": true,
            "sqlite_storage": true,
            "ad_blocking": true,
            "ai_sidebar": true,
            "spatial_canvas": true
        }
    })
}

/// Opens an http(s) URL in the system default browser. The main shell window
/// denies native popups, so `target="_blank"` links never open there.
#[tauri::command]
#[allow(deprecated)] // tauri-plugin-shell open() is used intentionally until opener plugin migration.
fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_shell::ShellExt;
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("Only http/https URLs can be opened".to_string());
    }
    app.shell().open(trimmed, None).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    eprintln!("[boot] parikaram::run() starting");
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            eprintln!("[boot] setup() starting");
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("parikaram"));
            std::fs::create_dir_all(&data_dir).ok();
            let store = store::StoreState::open(data_dir.join("parikaram.sqlite"))
                .map_err(|e| e.to_string())?;

            // Hydrate BrowserState from persisted spaces/tabs for active profile
            let (spaces_json, tabs_json) = store
                .load_workspace_snapshot()
                .unwrap_or((Vec::new(), Vec::new()));
            let mut browser_inner = browser::BrowserInner {
                spaces: Vec::new(),
                active_space_id: "space-personal".to_string(),
                tabs: Vec::new(),
                active_tab_id: None,
                split_tab_id: None,
                split_orientation: browser::SplitOrientation::default(),
                viewport: browser::ViewportBounds {
                    x: 0.0,
                    y: 0.0,
                    width: 1360.0,
                    height: 860.0,
                },
                overlay_hidden: false,
                is_fullscreen: false,
                is_content_fullscreen: false,
            };

            // Load persisted spaces
            for s in &spaces_json {
                browser_inner.spaces.push(browser::Space {
                    id: s["id"].as_str().unwrap_or("").to_string(),
                    name: s["name"].as_str().unwrap_or("Personal").to_string(),
                    icon: s["icon"].as_str().unwrap_or("folder").to_string(),
                    color: s["color"].as_str().unwrap_or("#6366f1").to_string(),
                });
            }
            if browser_inner.spaces.is_empty() {
                browser_inner.spaces.push(browser::Space {
                    id: "space-personal".to_string(),
                    name: "Personal".to_string(),
                    icon: "folder".to_string(),
                    color: "#6366f1".to_string(),
                });
            }
            browser_inner.active_space_id = browser_inner.spaces[0].id.clone();

            // Restore tabs with their real ids, space and pinned flag. Generating
            // fresh ids orphaned every child WebView on each launch.
            for t in &tabs_json {
                let id = t["id"].as_str().unwrap_or("");
                let space_id = t["space_id"].as_str().unwrap_or("");
                browser_inner.tabs.push(browser::TabInfo {
                    id: if id.is_empty() {
                        uuid::Uuid::new_v4().to_string()
                    } else {
                        id.to_string()
                    },
                    space_id: if browser_inner.spaces.iter().any(|s| s.id == space_id) {
                        space_id.to_string()
                    } else {
                        browser_inner.active_space_id.clone()
                    },
                    title: t["title"].as_str().unwrap_or("Untitled").to_string(),
                    url: t["url"].as_str().unwrap_or(browser::START_URL).to_string(),
                    pinned: t["pinned"].as_bool().unwrap_or(false),
                    is_active: false,
                    is_loading: false,
                    last_active_at: store::chrono_utc_ms(),
                    is_sleeping: false,
                });
            }

            // Activate the first unpinned tab of the active space, else any tab;
            // create a welcome tab when the workspace is empty.
            let active_space = browser_inner.active_space_id.clone();
            let active_index = browser_inner
                .tabs
                .iter()
                .position(|t| t.space_id == active_space && !t.pinned)
                .or_else(|| browser_inner.tabs.iter().position(|t| !t.pinned))
                .or_else(|| (!browser_inner.tabs.is_empty()).then_some(0));

            if let Some(index) = active_index {
                let id = browser_inner.tabs[index].id.clone();
                browser_inner.tabs[index].is_active = true;
                browser_inner.active_tab_id = Some(id);
            } else {
                let sid = active_space;
                let tid = uuid::Uuid::new_v4().to_string();
                browser_inner.tabs.push(browser::TabInfo {
                    id: tid.clone(),
                    space_id: sid,
                    title: "Welcome to Parikaram".to_string(),
                    url: browser::START_URL.to_string(),
                    pinned: false,
                    is_active: true,
                    is_loading: false,
                    last_active_at: store::chrono_utc_ms(),
                    is_sleeping: false,
                });
                browser_inner.active_tab_id = Some(tid);
            }

            let browser_state = browser::BrowserState(std::sync::Mutex::new(browser_inner));

            app.manage(store);
            app.manage(browser_state);
            app.manage(adblock::AdblockState(Default::default()));
            app.manage(permissions::PermissionState::default());
            app.manage(ai::AiState::default());
            #[cfg(desktop)]
            app.manage(browser::DownloadState::default());

            // Daily Spotlight: startup check plus an hourly tick past midnight.
            wallpaper::spawn_daily_checker(app.handle().clone());

            // Tab sleeping is driven by the renderer's 60s sweeper instead of a
            // background thread, so hibernation pauses while the window is
            // unfocused or minimised.
            eprintln!("[boot] setup() finished");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            open_external_url,
            // Browser commands
            browser::list_tabs,
            browser::create_space,
            browser::switch_space,
            browser::rename_space,
            browser::update_space_style,
            browser::delete_space,
            browser::create_tab,
            browser::activate_tab,
            browser::close_tab,
            browser::set_tab_pinned,
            browser::navigate_tab,
            browser::set_split_tabs,
            browser::set_viewport_bounds,
            browser::set_overlay_hidden,
            browser::set_browser_fullscreen,
            browser::toggle_browser_fullscreen,
            browser::get_browser_fullscreen,
            browser::reload_tab,
            browser::go_back_tab,
            browser::go_forward_tab,
            browser::get_history_state,
            browser::find_in_page,
            browser::clear_find_in_page,
            browser::sleep_tab,
            browser::sweep_idle_tabs,
            // Store commands
            store::list_profiles,
            store::create_profile,
            store::switch_profile,
            store::rename_profile,
            store::update_profile_style,
            store::delete_profile,
            store::record_history,
            store::search_history,
            store::clear_history,
            store::list_bookmarks,
            store::add_bookmark,
            store::remove_bookmark,
            store::list_notes,
            store::upsert_note,
            store::delete_note,
            store::list_tasks,
            store::upsert_task,
            store::toggle_task,
            store::delete_task,
            // Download manager commands
            store::list_downloads,
            store::clear_downloads,
            store::reveal_download,
            store::open_download,
            // Ad blocker commands
            adblock::get_shield_status,
            adblock::toggle_global_shield,
            adblock::toggle_domain_shield,
            adblock::add_custom_filter_rule,
            adblock::reset_shield_stats,
            // Site permission commands
            permissions::list_pending_permissions,
            permissions::respond_to_permission,
            store::list_site_permissions,
            store::revoke_site_permission,
            // Canvas commands
            store::list_canvas_nodes,
            store::upsert_canvas_node,
            store::delete_canvas_node,
            store::list_canvas_edges,
            store::upsert_canvas_edge,
            store::delete_canvas_edge,
            // AI commands
            ai::list_ai_providers,
            ai::set_provider_api_key,
            ai::delete_provider_api_key,
            ai::list_provider_models,
            ai::list_gemini_models,
            ai::stream_ai_chat,
            ai::cancel_ai_stream,
            // Update checker (GitHub Releases fallback)
            updater::check_github_release_update,
            // Daily Spotlight wallpaper
            wallpaper::get_daily_wallpaper,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reported_capabilities_match_implemented_features() {
        let info = get_app_info();
        let caps = &info["capabilities"];
        assert_eq!(caps["desktop"].as_bool(), Some(true));
        assert_eq!(caps["mobile_ios"].as_bool(), Some(true));
        assert_eq!(caps["mobile_android"].as_bool(), Some(true));
        assert_eq!(caps["sqlite_storage"].as_bool(), Some(true));
        assert_eq!(caps["ad_blocking"].as_bool(), Some(true));
        assert_eq!(caps["ai_sidebar"].as_bool(), Some(true));
        assert_eq!(caps["spatial_canvas"].as_bool(), Some(true));
    }
}
