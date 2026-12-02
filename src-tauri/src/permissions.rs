//! Browser-owned site permission prompts.
//!
//! Tauri's permission hook is synchronous, so Parikaram answers it itself
//! instead of letting the webview raise a native prompt: a saved decision is
//! applied immediately, and a first request is answered `deny` while the glass
//! prompt is shown. Answering "Allow" then persists the decision for every
//! later request of that site.

use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{AppHandle, Emitter, Manager};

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

#[derive(Default)]
pub struct PermissionState(pub Mutex<Vec<PermissionRequest>>);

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

/// Answers one `on_permission_request` call for a child webview.
pub fn handle_request(
    app: &AppHandle,
    tab_id: &str,
    webview: &tauri::Webview,
    kind: PermissionKind,
) -> PermissionResponse {
    // The permission belongs to the tab's page, which is also what the omnibox
    // shows, so a prompt always names the site the user believes they are on.
    let Some(origin) = webview.url().ok().as_ref().and_then(request_origin) else {
        return PermissionResponse::Deny;
    };
    let permission = kind.to_string();
    let Some(store) = app.try_state::<crate::store::StoreState>() else {
        return PermissionResponse::Deny;
    };
    let profile_id = store.active_profile_id();

    // A saved decision answers the page without opening a second prompt.
    match store.site_permission(&profile_id, &origin, &permission) {
        Ok(Some(decision)) if decision == "allow" => return PermissionResponse::Allow,
        Ok(Some(_)) => return PermissionResponse::Deny,
        // No row, or an unreadable store: fall through to the prompt.
        _ => {}
    }

    let Some(state) = app.try_state::<PermissionState>() else {
        return PermissionResponse::Deny;
    };
    let Ok(mut pending) = state.0.lock() else {
        return PermissionResponse::Deny;
    };
    // The same site asking again reuses its open prompt instead of stacking;
    // only a new site+permission pair is worth an event.
    let (request, is_new) = match pending.iter().find(|entry| {
        entry.profile_id == profile_id && entry.origin == origin && entry.permission == permission
    }) {
        Some(open) => (open.clone(), false),
        None => {
            if pending.len() >= MAX_PENDING_REQUESTS {
                pending.remove(0);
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

    if is_new {
        if let Err(error) = app.emit(PERMISSION_REQUESTED_EVENT, &request) {
            eprintln!("Failed to emit permission request: {error}");
        }
    }

    PermissionResponse::Deny
}

/// Drops the prompts of a tab that was just closed: nothing can answer them
/// once its page is gone.
pub fn forget_tab(app: &AppHandle, tab_id: &str) {
    let Some(state) = app.try_state::<PermissionState>() else {
        return;
    };
    let Ok(mut pending) = state.0.lock() else {
        return;
    };
    pending.retain(|entry| entry.tab_id != tab_id);
}

#[tauri::command]
pub async fn list_pending_permissions(
    state: tauri::State<'_, PermissionState>,
) -> Result<Vec<PermissionRequest>, String> {
    let pending = state.0.lock().map_err(|e| e.to_string())?;
    Ok(pending.clone())
}

#[tauri::command]
pub async fn respond_to_permission(
    store: tauri::State<'_, crate::store::StoreState>,
    state: tauri::State<'_, PermissionState>,
    request_id: String,
    decision: String,
    persist: Option<bool>,
) -> Result<(), String> {
    let decision = normalize_decision(&decision)?;
    let request = {
        let mut pending = state.0.lock().map_err(|e| e.to_string())?;
        let index = pending
            .iter()
            .position(|entry| entry.request_id == request_id)
            .ok_or_else(|| "This permission request is no longer open".to_string())?;
        pending.remove(index)
    };

    if persist.unwrap_or(false) {
        store.set_site_permission(
            &request.profile_id,
            &request.origin,
            &request.permission,
            decision,
        )?;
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
}
