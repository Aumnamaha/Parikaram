//! Browser-owned site permission prompts.
//!
//! On Windows the WebView2 `PermissionRequested` event is deferred until the
//! user answers the glass prompt, so Allow/Block applies to the original
//! `getUserMedia` / geolocation call without reloading the page (a reload would
//! interrupt a live Google Meet call). Other platforms use Tauri's synchronous
//! permission hook: a saved decision is applied immediately, and a first
//! request is answered `deny` while the prompt is shown, with a reload after
//! Allow so the page asks again.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::Mutex;
use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{AppHandle, Emitter, Manager};

#[cfg(windows)]
use std::cell::RefCell;
#[cfg(windows)]
use std::collections::HashMap;

/// Emitted when a page asks for a permission that no saved decision covers.
pub const PERMISSION_REQUESTED_EVENT: &str = "permission:requested";

/// A page can ask repeatedly. Older unanswered prompts are dropped so the
/// banner can never grow without bound.
const MAX_PENDING_REQUESTS: usize = 32;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionRequest {
    pub request_id: String,
    pub profile_id: String,
    pub origin: String,
    pub permission: String,
    pub tab_id: String,
    pub requested_at: i64,
}

/// Pending Allow/Block prompts plus in-memory grants for the running session.
/// A session grant lets a page use a permission straight after the user clicks
/// Allow (even with "Remember" unchecked) without asking again.
pub struct PermissionState {
    pub pending: Mutex<Vec<PermissionRequest>>,
    pub session_grants: Mutex<HashSet<(String, String, String)>>,
}

impl Default for PermissionState {
    fn default() -> Self {
        Self {
            pending: Mutex::new(Vec::new()),
            session_grants: Mutex::new(HashSet::new()),
        }
    }
}

/// The WebView2 event args held open for one pending prompt. COM interfaces
/// are not `Send`, so they live in UI-thread local storage and are only touched
/// from the UI thread.
#[cfg(windows)]
struct DeferredPermission {
    args: webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2PermissionRequestedEventArgs,
    deferral: webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Deferral,
}

#[cfg(windows)]
thread_local! {
    static DEFERRED_PERMISSIONS: RefCell<HashMap<String, Vec<DeferredPermission>>> =
        RefCell::new(HashMap::new());
}

/// Outcome of one permission check, shared by the deferred WebView2 handler
/// and the synchronous fallback hook.
enum RequestAnswer {
    Allow,
    Deny,
    Prompt {
        request: PermissionRequest,
        is_new: bool,
    },
}

/// Reads the page URL of a tab from `BrowserState` instead of calling
/// `webview.url()`. `PermissionRequested` runs synchronously on the WebView2
/// UI thread; `webview.url()` hops to that same thread and blocks, which
/// deadlocks the handler before the prompt can ever be emitted.
fn tab_origin(app: &AppHandle, tab_id: &str) -> Option<String> {
    let state = app.try_state::<crate::browser::BrowserState>()?;
    let tab_url = {
        let inner = state.0.lock().ok()?;
        inner
            .tabs
            .iter()
            .find(|tab| tab.id == tab_id)
            .map(|tab| tab.url.clone())?
    };
    let parsed = url::Url::parse(&tab_url).ok()?;
    request_origin(&parsed)
}

/// The site a permission belongs to. Opaque origins (`data:`, `blob:`) have no
/// site to remember, so they are never turned into a prompt.
pub fn request_origin(url: &url::Url) -> Option<String> {
    let origin = url.origin();
    origin.is_tuple().then(|| origin.ascii_serialization())
}

/// Only `allow` and `deny` are ever written, so a malformed IPC call cannot
/// store a decision the permission handler would not understand.
pub fn normalize_decision(raw: &str) -> Result<&'static str, String> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "allow" => Ok("allow"),
        "deny" | "block" => Ok("deny"),
        other => Err(format!("Unknown permission decision: {other}")),
    }
}

/// Checks saved/session decisions and queues a prompt when the site has no
/// decision yet. Runs on the UI thread inside the WebView2 permission event.
fn evaluate_request(app: &AppHandle, tab_id: &str, kind: PermissionKind) -> RequestAnswer {
    // The permission belongs to the tab's page, which is also what the omnibox
    // shows, so a prompt always names the site the user believes they are on.
    let Some(origin) = tab_origin(app, tab_id) else {
        return RequestAnswer::Deny;
    };
    let permission = kind.to_string();
    let Some(store) = app.try_state::<crate::store::StoreState>() else {
        return RequestAnswer::Deny;
    };
    let profile_id = store.active_profile_id();

    // A decision made earlier in this session answers immediately, even when
    // the user chose not to remember it on disk.
    if let Some(state) = app.try_state::<PermissionState>() {
        if let Ok(grants) = state.session_grants.lock() {
            if grants.contains(&(profile_id.clone(), origin.clone(), permission.clone())) {
                return RequestAnswer::Allow;
            }
        }
    }

    // A saved decision answers the page without opening a second prompt.
    match store.site_permission(&profile_id, &origin, &permission) {
        Ok(Some(decision)) if decision == "allow" => return RequestAnswer::Allow,
        Ok(Some(_)) => return RequestAnswer::Deny,
        // No row, or an unreadable store: fall through to the prompt.
        _ => {}
    }

    let Some(state) = app.try_state::<PermissionState>() else {
        return RequestAnswer::Deny;
    };
    let Ok(mut pending) = state.pending.lock() else {
        return RequestAnswer::Deny;
    };
    #[cfg(windows)]
    let mut evicted: Option<String> = None;
    // The same site asking again reuses its open prompt instead of stacking;
    // only a new site+permission pair is worth an event.
    let (request, is_new) = match pending.iter().find(|entry| {
        entry.profile_id == profile_id && entry.origin == origin && entry.permission == permission
    }) {
        Some(open) => (open.clone(), false),
        None => {
            if pending.len() >= MAX_PENDING_REQUESTS {
                let old = pending.remove(0);
                #[cfg(windows)]
                {
                    evicted = Some(old.request_id);
                }
            }
            let fresh = PermissionRequest {
                request_id: uuid::Uuid::new_v4().to_string(),
                profile_id,
                origin,
                permission,
                tab_id: tab_id.to_string(),
                requested_at: crate::store::chrono_utc_ms(),
            };
            pending.push(fresh.clone());
            (fresh, true)
        }
    };
    drop(pending);

    #[cfg(windows)]
    if let Some(request_id) = evicted {
        // An evicted prompt can no longer be answered; deny its deferred event
        // so the page's promise settles instead of hanging.
        deny_deferred_on_ui_thread(&request_id);
    }

    RequestAnswer::Prompt { request, is_new }
}

fn emit_permission_request(app: &AppHandle, request: &PermissionRequest) {
    if let Err(error) = app.emit(PERMISSION_REQUESTED_EVENT, request) {
        eprintln!("Failed to emit permission request: {error}");
    }
}

/// Answers one Tauri permission hook call on platforms without deferred
/// WebView2 events.
#[cfg(not(windows))]
pub fn handle_request(app: &AppHandle, tab_id: &str, kind: PermissionKind) -> PermissionResponse {
    match evaluate_request(app, tab_id, kind) {
        RequestAnswer::Allow => PermissionResponse::Allow,
        RequestAnswer::Deny => PermissionResponse::Deny,
        RequestAnswer::Prompt { request, is_new } => {
            if is_new {
                emit_permission_request(app, &request);
            }
            PermissionResponse::Deny
        }
    }
}

/// Entry point for Tauri's synchronous `on_permission_request` hook. On
/// Windows the real work is done by the deferred WebView2 handler installed
/// with `install_permission_handler`, so this hook must leave the event alone
/// (`Default`) instead of denying the request early.
pub fn tauri_permission_hook(
    app: &AppHandle,
    tab_id: &str,
    kind: PermissionKind,
) -> PermissionResponse {
    #[cfg(windows)]
    {
        let _ = (app, tab_id, kind);
        PermissionResponse::Default
    }
    #[cfg(not(windows))]
    {
        handle_request(app, tab_id, kind)
    }
}

#[cfg(windows)]
fn permission_kind_from_webview2(
    kind: webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_PERMISSION_KIND,
) -> PermissionKind {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    if kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE {
        PermissionKind::Microphone
    } else if kind == COREWEBVIEW2_PERMISSION_KIND_CAMERA {
        PermissionKind::Camera
    } else if kind == COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION {
        PermissionKind::Geolocation
    } else if kind == COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS {
        PermissionKind::Notifications
    } else if kind == COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ {
        PermissionKind::ClipboardRead
    } else if kind == COREWEBVIEW2_PERMISSION_KIND_LOCAL_FONTS {
        PermissionKind::LocalFonts
    } else if kind == COREWEBVIEW2_PERMISSION_KIND_OTHER_SENSORS {
        PermissionKind::Sensors
    } else if kind == COREWEBVIEW2_PERMISSION_KIND_MIDI_SYSTEM_EXCLUSIVE_MESSAGES {
        PermissionKind::Midi
    } else if kind == COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS {
        PermissionKind::AutomaticDownloads
    } else if kind == COREWEBVIEW2_PERMISSION_KIND_FILE_READ_WRITE {
        PermissionKind::FileSystemAccess
    } else if kind == COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY {
        PermissionKind::Autoplay
    } else if kind == COREWEBVIEW2_PERMISSION_KIND_WINDOW_MANAGEMENT {
        PermissionKind::WindowManagement
    } else {
        PermissionKind::Other
    }
}

#[cfg(windows)]
fn defer_permission(
    request_id: &str,
    args: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2PermissionRequestedEventArgs,
    deferral: webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Deferral,
) {
    DEFERRED_PERMISSIONS.with(|slot| {
        slot.borrow_mut()
            .entry(request_id.to_string())
            .or_default()
            .push(DeferredPermission {
                args: args.clone(),
                deferral,
            });
    });
}

#[cfg(windows)]
fn complete_deferred_entries(entries: Option<Vec<DeferredPermission>>, allow: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    let Some(entries) = entries else {
        return;
    };
    let state = if allow {
        COREWEBVIEW2_PERMISSION_STATE_ALLOW
    } else {
        COREWEBVIEW2_PERMISSION_STATE_DENY
    };
    // SAFETY: called only on the UI thread that owns these COM objects.
    unsafe {
        for entry in entries {
            let _ = entry.args.SetState(state);
            let _ = entry.deferral.Complete();
        }
    }
}

#[cfg(windows)]
fn deny_deferred_on_ui_thread(request_id: &str) {
    let entries = DEFERRED_PERMISSIONS.with(|slot| slot.borrow_mut().remove(request_id));
    complete_deferred_entries(entries, false);
}

/// Asks the UI thread to drop a deferred request with Deny. Used when the
/// prompt disappears (tab closed, profile switched, request evicted).
fn deny_deferred_permission(app: &AppHandle, request_id: &str) {
    #[cfg(windows)]
    {
        let id = request_id.to_string();
        let _ = app.run_on_main_thread(move || {
            deny_deferred_on_ui_thread(&id);
        });
    }
    #[cfg(not(windows))]
    {
        let _ = (app, request_id);
    }
}

/// Applies the user's answer to the original deferred WebView2 event. Returns
/// true when such an event was waiting; when false, the caller may need the
/// reload fallback used by platforms without deferral.
#[cfg(windows)]
fn answer_deferred_permission(app: &AppHandle, request_id: &str, allow: bool) -> bool {
    let (tx, rx) = std::sync::mpsc::sync_channel::<bool>(1);
    let id = request_id.to_string();
    let scheduled = app.run_on_main_thread(move || {
        let entries = DEFERRED_PERMISSIONS.with(|slot| slot.borrow_mut().remove(&id));
        let answered = entries.as_ref().is_some_and(|list| !list.is_empty());
        complete_deferred_entries(entries, allow);
        let _ = tx.send(answered);
    });
    if scheduled.is_err() {
        return false;
    }
    rx.recv_timeout(std::time::Duration::from_secs(2))
        .unwrap_or(false)
}

#[cfg(windows)]
fn answer_deferred_permission_any(app: &AppHandle, request_id: &str, allow: bool) -> bool {
    answer_deferred_permission(app, request_id, allow)
}

#[cfg(not(windows))]
fn answer_deferred_permission_any(_app: &AppHandle, _request_id: &str, _allow: bool) -> bool {
    false
}

/// Installs the WebView2 permission handler with deferral support. The page's
/// request stays open on the UI thread until the glass prompt is answered, so
/// clicking Allow works without reloading the page.
#[cfg(windows)]
pub fn install_permission_handler(app: &AppHandle, webview: &tauri::Webview, tab_id: &str) {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, PermissionRequestedEventHandler};
    let handle = app.clone();
    let tab = tab_id.to_string();
    let _ = webview.with_webview(move |platform| {
        // SAFETY: `with_webview` runs on the UI thread that created these COM
        // objects, which is the only thread allowed to touch them.
        unsafe {
            let Ok(core) = platform.controller().CoreWebView2() else {
                return;
            };
            let handle = handle.clone();
            let tab = tab.clone();
            let handler =
                PermissionRequestedEventHandler::create(Box::new(move |_sender, args| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let mut raw_kind = COREWEBVIEW2_PERMISSION_KIND::default();
                    args.PermissionKind(&mut raw_kind)?;
                    let kind = permission_kind_from_webview2(raw_kind);
                    match evaluate_request(&handle, &tab, kind) {
                        RequestAnswer::Allow => {
                            let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
                        }
                        RequestAnswer::Deny => {
                            let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY);
                        }
                        RequestAnswer::Prompt { request, is_new } => {
                            if let Ok(deferral) = args.GetDeferral() {
                                defer_permission(&request.request_id, &args, deferral);
                            } else {
                                let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY);
                            }
                            if is_new {
                                emit_permission_request(&handle, &request);
                            }
                        }
                    }
                    Ok(())
                }));
            let mut token = 0;
            if let Err(error) = core.add_PermissionRequested(&handler, &mut token) {
                eprintln!("Failed to attach permission handler: {error}");
            }
        }
    });
}

#[cfg(not(windows))]
pub fn install_permission_handler(_app: &AppHandle, _webview: &tauri::Webview, _tab_id: &str) {}

/// Drops the prompts of a tab that was just closed: nothing can answer them
/// once its page is gone.
pub fn forget_tab(app: &AppHandle, tab_id: &str) {
    let Some(state) = app.try_state::<PermissionState>() else {
        return;
    };
    let removed: Vec<String> = {
        let Ok(mut pending) = state.pending.lock() else {
            return;
        };
        let mut removed = Vec::new();
        pending.retain(|entry| {
            if entry.tab_id == tab_id {
                removed.push(entry.request_id.clone());
                false
            } else {
                true
            }
        });
        removed
    };
    for request_id in removed {
        deny_deferred_permission(app, &request_id);
    }
}

/// Drops every pending prompt, for example after a profile switch. Their
/// deferred WebView2 events are denied so pages are not left waiting.
pub fn clear_pending(app: &AppHandle) {
    let Some(state) = app.try_state::<PermissionState>() else {
        return;
    };
    let removed: Vec<String> = state
        .pending
        .lock()
        .map(|mut pending| pending.drain(..).map(|entry| entry.request_id).collect())
        .unwrap_or_default();
    for request_id in removed {
        deny_deferred_permission(app, &request_id);
    }
}

#[tauri::command]
pub async fn list_pending_permissions(
    state: tauri::State<'_, PermissionState>,
) -> Result<Vec<PermissionRequest>, String> {
    let pending = state.pending.lock().map_err(|e| e.to_string())?;
    Ok(pending.clone())
}

#[tauri::command]
pub async fn respond_to_permission(
    app: AppHandle,
    store: tauri::State<'_, crate::store::StoreState>,
    state: tauri::State<'_, PermissionState>,
    request_id: String,
    decision: String,
    persist: Option<bool>,
) -> Result<(), String> {
    let decision = normalize_decision(&decision)?;
    let request = {
        let mut pending = state.pending.lock().map_err(|e| e.to_string())?;
        let index = pending
            .iter()
            .position(|entry| entry.request_id == request_id)
            .ok_or_else(|| "This permission request is no longer open".to_string())?;
        pending.remove(index)
    };

    if decision == "allow" {
        // Allow the page straight away for this session, even when "Remember"
        // is unchecked.
        if let Ok(mut grants) = state.session_grants.lock() {
            grants.insert((
                request.profile_id.clone(),
                request.origin.clone(),
                request.permission.clone(),
            ));
        }
    }

    if persist.unwrap_or(false) {
        store.set_site_permission(
            &request.profile_id,
            &request.origin,
            &request.permission,
            decision,
        )?;
    }

    // On Windows the original WebView2 request is waiting on a deferral.
    // Answering it directly lets getUserMedia / geolocation continue without a
    // page reload, so a live call is never interrupted.
    let answered_directly =
        answer_deferred_permission_any(&app, &request.request_id, decision == "allow");

    if decision == "allow" && !answered_directly {
        // Fallback for platforms whose permission hook is synchronous: the
        // first request was already denied, so reload only when the answer
        // could not be applied to the original call. On Windows this path is
        // not taken for normal prompts.
        if let Some(webview) = app.get_webview(&format!("tab-{}", request.tab_id)) {
            let _ = webview.reload();
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_only_site_origins_are_prompted() {
        let site = url::Url::parse("https://meet.example.com/room/42").unwrap();
        assert_eq!(
            request_origin(&site).as_deref(),
            Some("https://meet.example.com")
        );

        // A non-default port is part of the site, so localhost stays itself.
        let port = url::Url::parse("http://localhost:1420/index.html").unwrap();
        assert_eq!(
            request_origin(&port).as_deref(),
            Some("http://localhost:1420")
        );

        let opaque = url::Url::parse("data:text/html,hi").unwrap();
        assert_eq!(request_origin(&opaque), None);
    }

    #[test]
    fn test_decisions_are_normalized() {
        assert_eq!(normalize_decision(" Allow ").unwrap(), "allow");
        assert_eq!(normalize_decision("DENY").unwrap(), "deny");
        assert_eq!(normalize_decision("block").unwrap(), "deny");
        assert!(normalize_decision("maybe").is_err());
        assert!(normalize_decision("").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn test_webview2_permission_kinds_map_to_prompt_names() {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        assert_eq!(
            permission_kind_from_webview2(COREWEBVIEW2_PERMISSION_KIND_MICROPHONE).to_string(),
            "microphone"
        );
        assert_eq!(
            permission_kind_from_webview2(COREWEBVIEW2_PERMISSION_KIND_CAMERA).to_string(),
            "camera"
        );
        assert_eq!(
            permission_kind_from_webview2(COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION).to_string(),
            "geolocation"
        );
        assert_eq!(
            permission_kind_from_webview2(COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS).to_string(),
            "notifications"
        );
        assert_eq!(
            permission_kind_from_webview2(COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ).to_string(),
            "clipboard-read"
        );
    }
}
