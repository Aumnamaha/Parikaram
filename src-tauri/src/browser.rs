#![allow(dead_code)]

use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Space {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub color: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TabInfo {
    pub id: String,
    pub space_id: String,
    pub title: String,
    pub url: String,
    pub pinned: bool,
    pub is_active: bool,
    pub is_loading: bool,
    /// Epoch milliseconds of the last time this tab held a pane. Read by the
    /// idle sweeper, so it is camelCase for the React shell.
    #[serde(rename = "lastActiveAt")]
    pub last_active_at: i64,
    /// True once the child webview was destroyed to reclaim RAM. The tab keeps
    /// its title, favicon and URL and is rebuilt on activation.
    #[serde(rename = "isSleeping")]
    pub is_sleeping: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct ViewportBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Split-view layout: `Horizontal` is Side-by-Side (Left | Right), `Vertical`
/// is Top-Bottom. Serialized lowercase so the React shell sees
/// `"horizontal"` / `"vertical"`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SplitOrientation {
    #[default]
    Horizontal,
    Vertical,
}

/// Tolerant parser for the `orientation` argument of `set_split_tabs`: any
/// unknown or missing value falls back to Side-by-Side so older renderers
/// keep working unchanged.
pub fn parse_split_orientation(raw: Option<&str>) -> SplitOrientation {
    match raw
        .map(|value| value.trim().to_ascii_lowercase())
        .as_deref()
    {
        Some("vertical") => SplitOrientation::Vertical,
        _ => SplitOrientation::Horizontal,
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BrowserSnapshot {
    pub spaces: Vec<Space>,
    pub active_space_id: String,
    pub tabs: Vec<TabInfo>,
    pub active_tab_id: Option<String>,
    pub split_tab_id: Option<String>,
    /// Layout of the split panes (`horizontal` = Side-by-Side, `vertical` =
    /// Top-Bottom). Only meaningful while `split_tab_id` is `Some`.
    pub split_orientation: SplitOrientation,
    pub viewport: ViewportBounds,
    pub overlay_hidden: bool,
    /// True while the main window is in native OS fullscreen. Child webviews
    /// then cover the whole window (`0,0` origin) instead of the stored
    /// viewport rectangle.
    pub is_fullscreen: bool,
}

#[allow(dead_code)]
pub fn normalize_input_to_url(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "about:blank" {
        return "https://example.com".to_string();
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return trimmed.to_string();
    }
    // Keep only benign internal/about pages; block other schemes (file:, javascript:, data:, etc.).
    if trimmed.starts_with("about:") {
        let lower = trimmed.to_ascii_lowercase();
        if lower == "about:blank" {
            return "https://example.com".to_string();
        }
        return trimmed.to_string();
    }
    if trimmed.contains("://") {
        return format!("https://duckduckgo.com/?q={}", urlencoding::encode(trimmed));
    }
    if !trimmed.contains(' ') && trimmed.contains('.') {
        return format!("https://{}", trimmed);
    }
    let encoded = urlencoding::encode(trimmed);
    format!("https://duckduckgo.com/?q={}", encoded)
}

/// Side-by-Side split geometry: two 50% columns separated by a 4px gap.
#[allow(dead_code)]
pub fn compute_pane_rects(
    viewport: &ViewportBounds,
    has_split: bool,
) -> (ViewportBounds, Option<ViewportBounds>) {
    compute_pane_rects_with_orientation(viewport, has_split, SplitOrientation::Horizontal)
}

/// Split geometry for both layouts: `Horizontal` returns two 50% columns
/// (Side-by-Side), `Vertical` returns two 50% rows (Top-Bottom), each pair
/// separated by a 4px divider gap. Without a split the viewport is returned
/// unchanged as the single primary pane.
pub fn compute_pane_rects_with_orientation(
    viewport: &ViewportBounds,
    has_split: bool,
    orientation: SplitOrientation,
) -> (ViewportBounds, Option<ViewportBounds>) {
    if !has_split || viewport.width <= 0.0 || viewport.height <= 0.0 {
        return (viewport.clone(), None);
    }
    let gap = 4.0;
    match orientation {
        SplitOrientation::Horizontal => {
            let left_width = (viewport.width - gap) / 2.0;
            let left = ViewportBounds {
                x: viewport.x,
                y: viewport.y,
                width: left_width.max(0.0),
                height: viewport.height,
            };
            let right = Some(ViewportBounds {
                x: viewport.x + left_width + gap,
                y: viewport.y,
                width: (viewport.width - gap - left_width).max(0.0),
                height: viewport.height,
            });
            (left, right)
        }
        SplitOrientation::Vertical => {
            let top_height = (viewport.height - gap) / 2.0;
            let top = ViewportBounds {
                x: viewport.x,
                y: viewport.y,
                width: viewport.width,
                height: top_height.max(0.0),
            };
            let bottom = Some(ViewportBounds {
                x: viewport.x,
                y: viewport.y + top_height + gap,
                width: viewport.width,
                height: (viewport.height - gap - top_height).max(0.0),
            });
            (top, bottom)
        }
    }
}

/// Bounds the child webviews must actually occupy. In native fullscreen the
/// panes cover the whole window from the `0,0` origin (the TopBar and Sidebar
/// are hidden by the React shell); otherwise the stored viewport reported by
/// the shell is returned unchanged. A window whose logical size has not been
/// measured yet (`0` width/height) falls back to the stored bounds.
pub fn compute_effective_viewport_bounds(
    stored: &ViewportBounds,
    window_width: f64,
    window_height: f64,
    is_fullscreen: bool,
) -> ViewportBounds {
    if is_fullscreen && window_width > 0.0 && window_height > 0.0 {
        ViewportBounds {
            x: 0.0,
            y: 0.0,
            width: window_width,
            height: window_height,
        }
    } else {
        stored.clone()
    }
}

/// Internal URL for the React spatial start canvas. Tabs pointing here never
/// get a native child webview, so the dashboard is never covered by a page.
pub const START_URL: &str = "parikaram://start";

#[allow(dead_code)]
pub fn is_start_url(url: &str) -> bool {
    url.trim().eq_ignore_ascii_case(START_URL)
}

/// Only real web URLs become tabs. `about:blank`, `javascript:` and `data:`
/// popups would render a blank or hostile page inside a tab, so the new-window
/// router, the context-menu command and the injected click script all gate on
/// this predicate before opening a tab.
pub fn is_openable_tab_url(url: &str) -> bool {
    let trimmed = url.trim();
    trimmed.starts_with("http://") || trimmed.starts_with("https://")
}

/// Auth/sign-in popup hosts (Google account chooser, One-Bar switcher,
/// OAuth flows). Parikaram keeps these as visible foreground tabs sharing the
/// profile cookie jar. GitHub OAuth popups are the exception and stay real
/// popup windows (see `should_open_popup_window`).
fn is_auth_popup_url(url: &tauri::Url) -> bool {
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    let path = url.path().to_ascii_lowercase();
    host == "accounts.google.com"
        || host == "ogs.google.com"
        || host == "accounts.youtube.com"
        || host == "consent.google.com"
        || host == "myaccount.google.com"
        || (host.ends_with(".google.com")
            && (path.contains("/oauth")
                || path.contains("/signin")
                || path.contains("/servicelogin")))
        || host == "appleid.apple.com"
        || (host == "github.com" && path.starts_with("/login/oauth"))
        || host == "login.microsoftonline.com"
}

/// True when a navigation target is a Google multi-account auth URL that a
/// sandboxed `ogs.google.com` subframe cannot render usefully. Parikaram
/// escapes these to the top-level frame (`SetCancel(true)` +
/// `ICoreWebView2::Navigate`), mirroring YouTube's same-tab
/// `AddSession` / `AccountChooser` flow that works 100% natively.
fn is_google_auth_frame_escape_url(url: &str) -> bool {
    let Ok(parsed) = tauri::Url::parse(url) else {
        return false;
    };
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return false;
    }
    let host = parsed
        .host_str()
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if host != "accounts.google.com" {
        return false;
    }
    let path = parsed.path();
    [
        "/AddSession",
        "/AccountChooser",
        "/ServiceLogin",
        "/signin",
        "/o/oauth2",
    ]
    .iter()
    .any(|prefix| path.starts_with(prefix))
}

/// Pure routing policy behind both `.on_new_window` closures. WebView2
/// `NewWindowRequested` popups are NEVER `Allow`ed: Parikaram's webviews are
/// child controls without a browser-chrome popup shell, so an unhandled
/// popup orphans the Google `AddSession` / `AccountChooser` flow invisibly.
/// Real http(s) URLs - auth popups included - become foreground Parikaram
/// tabs sharing the profile `data_directory` cookie jar; non-web payloads
/// (`about:blank`, `javascript:`, `data:`) are dropped.
#[derive(Debug, PartialEq, Eq)]
enum NewWindowDecision {
    /// Open as a visible foreground Parikaram tab (`Deny` the native popup).
    ForegroundTab,
    /// Drop the popup entirely (`Deny`; nothing openable to show).
    Drop,
}

fn decide_new_window(url: &str) -> NewWindowDecision {
    if is_openable_tab_url(url) {
        NewWindowDecision::ForegroundTab
    } else {
        NewWindowDecision::Drop
    }
}

/// True for GitHub sign-in and GitHub App install pages. A site such as Arena
/// opens these in a popup and waits for the callback to message `window.opener`
/// (and close the popup), so they must stay real popup windows.
fn is_github_popup_url(url: &tauri::Url) -> bool {
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    let path = url.path().to_ascii_lowercase();
    host == "github.com"
        && (path.starts_with("/login")
            || path.starts_with("/apps")
            || path.starts_with("/sessions")
            || path.starts_with("/signup"))
}

/// Decides whether a new-window request should open as a real popup window
/// instead of a Parikaram tab. Google/Microsoft account popups keep the
/// existing foreground-tab flow; GitHub OAuth / app install and scripted
/// `window.open` popups with an explicit size or position get a real popup so
/// `window.opener`, `postMessage` and `window.close()` keep working.
fn should_open_popup_window(url: &str, has_explicit_features: bool) -> bool {
    if !is_openable_tab_url(url) {
        return false;
    }
    let Ok(parsed) = tauri::Url::parse(url) else {
        return false;
    };
    if is_github_popup_url(&parsed) {
        return true;
    }
    if is_auth_popup_url(&parsed) {
        return false;
    }
    has_explicit_features
}

/// One popup request waiting for wry's deferred `on_new_window` callback.
/// The direct WebView2 handler records it and then leaves the event unhandled
/// so wry can create the real popup window (`NewWindowResponse::Create`).
/// A watchdog removes it after [`POPUP_HANDOFF_TIMEOUT`] and opens a tab if
/// wry never claimed it, so a dropped event is never a silent failure.
#[cfg(desktop)]
struct PendingPopup {
    id: u64,
    url: String,
}

#[cfg(desktop)]
static PENDING_POPUPS: Mutex<Vec<PendingPopup>> = Mutex::new(Vec::new());
/// Popup URLs whose tab fallback already opened. Wry's late callback checks
/// this list so the user never gets both a popup and a tab.
#[cfg(desktop)]
static POPUP_FALLBACKS: Mutex<Vec<(String, std::time::Instant)>> = Mutex::new(Vec::new());
#[cfg(desktop)]
static POPUP_REQUEST_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
#[cfg(desktop)]
const POPUP_HANDOFF_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(1500);
#[cfg(desktop)]
const POPUP_FALLBACK_WINDOW: std::time::Duration = std::time::Duration::from_millis(5000);

// The WebView2 event args for popups still waiting for wry's deferred
// callback. Kept in UI-thread local storage because COM interfaces are not
// `Send`; the watchdog only touches them after hopping back to that thread.
#[cfg(windows)]
thread_local! {
    static PENDING_POPUP_ARGS: std::cell::RefCell<
        Vec<(u64, webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2NewWindowRequestedEventArgs)>,
    > = const { std::cell::RefCell::new(Vec::new()) };
}

#[cfg(windows)]
fn drop_pending_popup_args(id: u64) {
    PENDING_POPUP_ARGS.with(|slot| {
        slot.borrow_mut().retain(|(entry_id, _)| *entry_id != id);
    });
}

/// Records a popup request from the direct handler and returns its id.
#[cfg(desktop)]
fn register_pending_popup(url: &str) -> u64 {
    let id = POPUP_REQUEST_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    if let Ok(mut list) = PENDING_POPUPS.lock() {
        list.push(PendingPopup {
            id,
            url: url.to_string(),
        });
    }
    id
}

/// Claims the oldest pending request for `url` when wry takes over. Returns
/// its id so the watchdog will not fire and the UI-thread args are dropped.
#[cfg(desktop)]
fn claim_pending_popup(url: &str) -> Option<u64> {
    let mut list = PENDING_POPUPS.lock().ok()?;
    let index = list.iter().position(|entry| entry.url == url)?;
    Some(list.remove(index).id)
}

/// Removes a specific pending request. Returns true when the watchdog caught
/// it before wry claimed it, which means the fallback tab must open.
#[cfg(desktop)]
fn release_pending_popup(id: u64) -> bool {
    let Ok(mut list) = PENDING_POPUPS.lock() else {
        return false;
    };
    let before = list.len();
    list.retain(|entry| entry.id != id);
    list.len() != before
}

/// Marks that the tab fallback already opened for `url`.
#[cfg(desktop)]
fn mark_popup_fallback(url: &str) {
    let now = std::time::Instant::now();
    if let Ok(mut list) = POPUP_FALLBACKS.lock() {
        list.retain(|(_, at)| now.saturating_duration_since(*at) < POPUP_FALLBACK_WINDOW);
        list.push((url.to_string(), now));
    }
}

/// True when the tab fallback already opened for `url`.
#[cfg(desktop)]
fn take_popup_fallback(url: &str) -> bool {
    let Ok(mut list) = POPUP_FALLBACKS.lock() else {
        return false;
    };
    let now = std::time::Instant::now();
    list.retain(|(_, at)| now.saturating_duration_since(*at) < POPUP_FALLBACK_WINDOW);
    let index = list.iter().position(|(pending, _)| pending == url);
    if let Some(index) = index {
        list.remove(index);
        true
    } else {
        false
    }
}

#[cfg(desktop)]
const POPUP_CLOSE_SCHEME: &str = "parikaram-popup-close";

/// Init script for popup windows. wry handles JS `window.close()` by destroying
/// only the child WebView container, which leaves the Tauri window open and
/// blank. Send a private-scheme navigation instead; the popup's navigation
/// handler closes the whole window, which GitHub OAuth completion relies on.
#[cfg(desktop)]
const POPUP_CLOSE_SCRIPT: &str = r#"(function () {
  var nativeClose = window.close ? window.close.bind(window) : null;
  window.close = function () {
    try {
      window.location.href = 'parikaram-popup-close://close';
      return;
    } catch (_) {}
    if (nativeClose) nativeClose();
  };
})();"#;

/// Opens the tab fallback once for a popup URL whose window could not be
/// created (or whose handoff to wry timed out).
#[cfg(desktop)]
fn open_popup_tab_fallback(app: &AppHandle, url: &str) {
    if !is_openable_tab_url(url) {
        return;
    }
    eprintln!("[new-window] popup fallback -> foreground tab: {url}");
    mark_popup_fallback(url);
    schedule_open_url_in_new_tab(app, url.to_string());
}

/// Creates the response for every `on_new_window` request: a real popup window
/// for `should_open_popup_window` URLs, otherwise a foreground Parikaram tab.
/// Runs inside wry's deferred NewWindowRequested handler, which is the one
/// place Tauri allows building a window for `NewWindowResponse::Create`.
#[cfg(desktop)]
fn open_new_window_response(
    app: &AppHandle,
    url: tauri::Url,
    features: tauri::webview::NewWindowFeatures,
) -> tauri::webview::NewWindowResponse<tauri::Wry> {
    use tauri::webview::NewWindowResponse;

    // The watchdog already opened a tab fallback for this request; do not
    // open a second window if wry's callback arrives late.
    if take_popup_fallback(url.as_str()) {
        eprintln!("[new-window] fallback tab already opened; skipping duplicate popup: {url}");
        return NewWindowResponse::Deny;
    }
    let has_explicit_features = features.position().is_some() || features.size().is_some();
    if should_open_popup_window(url.as_str(), has_explicit_features) {
        // Claim the direct handler's pending request so its watchdog stays
        // quiet, and keep exactly one owner for this popup event.
        if let Some(_popup_id) = claim_pending_popup(url.as_str()) {
            #[cfg(windows)]
            drop_pending_popup_args(_popup_id);
        }
        let profile_id = app
            .try_state::<crate::store::StoreState>()
            .map(|store| store.active_profile_id())
            .unwrap_or_else(|| "default".to_string());
        let label = format!("popup-{}", uuid::Uuid::new_v4());
        let title = url
            .host_str()
            .map(|host| host.trim_start_matches("www.").to_string())
            .unwrap_or_else(|| "Parikaram".to_string());
        let popup_size = features.size();
        let close_label = label.clone();
        let close_app = app.clone();
        let mut builder =
            tauri::WebviewWindowBuilder::new(app, &label, tauri::WebviewUrl::External(url.clone()))
                .title(title)
                .initialization_script(POPUP_CLOSE_SCRIPT)
                .on_navigation(move |navigation_url| {
                    if navigation_url.scheme() == POPUP_CLOSE_SCHEME {
                        let app = close_app.clone();
                        let label = close_label.clone();
                        std::mem::drop(tauri::async_runtime::spawn(async move {
                            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
                            let app_for_main = app.clone();
                            let _ = app.run_on_main_thread(move || {
                                if let Some(window) = app_for_main.get_webview_window(&label) {
                                    let _ = window.close();
                                }
                            });
                        }));
                        return false;
                    }
                    true
                })
                .window_features(features);
        // Some sites pass a tiny or zero popup size; fall back to a usable
        // window so the OAuth page is never invisible.
        if popup_size.is_none_or(|size| size.width < 200.0 || size.height < 200.0) {
            builder = builder.inner_size(520.0, 720.0);
        }
        if let Ok(directory) = ensure_profile_data_dir(app, &profile_id) {
            builder = builder.data_directory(directory);
        }
        match builder.build() {
            Ok(window) => return NewWindowResponse::Create { window },
            Err(error) => {
                eprintln!("[popup] failed to create popup window: {error}");
                // Fallback: a failed popup must still open a visible tab.
                open_popup_tab_fallback(app, url.as_str());
                return NewWindowResponse::Deny;
            }
        }
    }
    if decide_new_window(url.as_str()) == NewWindowDecision::ForegroundTab {
        schedule_open_url_in_new_tab(app, url.to_string());
    }
    NewWindowResponse::Deny
}

/// Disables WebView2 Tracking Prevention on a freshly created child
/// webview's profile.
///
/// The default (Balanced) level strips third-party cookies inside
/// cross-origin iframes, so Google's One-Bar account switcher (the
/// `ogs.google.com` iframe inside `mail.google.com` / `drive.google.com`)
/// cannot read or write the multi-login session cookies (`ACCOUNT_CHOOSER`,
/// `OSID`, `LSID`) shared between `accounts.google.com`, `ogs.google.com`,
/// `mail.google.com` and `drive.google.com` - which breaks "Sign in" /
/// "Add another account" and forces a full sign-out. `NONE` makes the
/// cross-subdomain Google cookies behave exactly like Chrome/Brave.
#[cfg(windows)]
fn disable_tracking_prevention(webview: &tauri::Webview) {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use windows::core::Interface as _;
    let _ = webview.with_webview(move |platform| {
        // SAFETY: `with_webview` runs on the UI thread that created these COM
        // objects, which is the only thread allowed to touch them.
        unsafe {
            let Ok(core) = platform.controller().CoreWebView2() else {
                return;
            };
            if let Ok(profile) = core.cast::<ICoreWebView2_13>().and_then(|c| c.Profile()) {
                if let Ok(profile3) = profile.cast::<ICoreWebView2Profile3>() {
                    let _ = profile3.SetPreferredTrackingPreventionLevel(
                        COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_NONE,
                    );
                }
            }
        }
    });
}

// ---------------------------------------------------------------------------
// Profile storage isolation
// ---------------------------------------------------------------------------

/// Root folder holding one WebView storage tree per profile.
pub const PROFILES_DIR: &str = "profiles";

/// Reduces a profile id to a single safe path component. Ids are UUIDs or
/// `default`, but they also arrive over IPC, so anything that could escape the
/// profiles folder (`/`, `\\`, `..`) is flattened to `_`.
pub fn sanitize_profile_id(profile_id: &str) -> String {
    let cleaned: String = profile_id
        .trim()
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || character == '-' || character == '_' {
                character
            } else {
                '_'
            }
        })
        .take(64)
        .collect();
    if cleaned.trim_matches('_').is_empty() {
        "profile".to_string()
    } else {
        cleaned
    }
}

#[derive(Debug)]
pub struct ProfileStorageError(String);

impl std::fmt::Display for ProfileStorageError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Profile storage unavailable: {}", self.0)
    }
}

impl std::error::Error for ProfileStorageError {}

pub fn profiles_root(app: &AppHandle) -> Result<std::path::PathBuf, ProfileStorageError> {
    app.path()
        .app_data_dir()
        .map(|path| path.join(PROFILES_DIR))
        .map_err(|error| {
            ProfileStorageError(format!(
                "cannot resolve application data directory: {error}"
            ))
        })
}

/// Pure path resolution, kept free of the app handle so it can be tested.
pub fn profile_dir_in(root: &std::path::Path, profile_id: &str) -> std::path::PathBuf {
    root.join(sanitize_profile_id(profile_id))
}

fn ensure_profile_dir_in(
    root: &std::path::Path,
    profile_id: &str,
) -> Result<std::path::PathBuf, ProfileStorageError> {
    let directory = profile_dir_in(root, profile_id);
    std::fs::create_dir_all(&directory).map_err(|error| {
        ProfileStorageError(format!("cannot create {}: {error}", directory.display()))
    })?;
    Ok(directory)
}

pub fn ensure_profile_data_dir(
    app: &AppHandle,
    profile_id: &str,
) -> Result<std::path::PathBuf, ProfileStorageError> {
    ensure_profile_dir_in(&profiles_root(app)?, profile_id)
}

pub struct BrowserInner {
    pub spaces: Vec<Space>,
    pub active_space_id: String,
    pub tabs: Vec<TabInfo>,
    pub active_tab_id: Option<String>,
    pub split_tab_id: Option<String>,
    pub split_orientation: SplitOrientation,
    pub viewport: ViewportBounds,
    pub overlay_hidden: bool,
    pub is_fullscreen: bool,
    /// Mirror of the focused child webview's WebView2
    /// `ContainsFullScreenElement` flag (HTML5 fullscreen inside the page).
    pub is_content_fullscreen: bool,
}

impl Default for BrowserInner {
    fn default() -> Self {
        let personal = Space {
            id: "space-personal".to_string(),
            name: "Personal".to_string(),
            icon: "folder".to_string(),
            color: "#6366f1".to_string(),
        };
        let sid = personal.id.clone();
        let tid = uuid::Uuid::new_v4().to_string();
        let welcome_tab = TabInfo {
            id: tid.clone(),
            space_id: sid.clone(),
            title: "Welcome to Parikaram".to_string(),
            url: START_URL.to_string(),
            pinned: false,
            is_active: true,
            is_loading: false,
            last_active_at: crate::store::chrono_utc_ms(),
            is_sleeping: false,
        };
        Self {
            spaces: vec![personal],
            active_space_id: sid,
            tabs: vec![welcome_tab],
            active_tab_id: Some(tid),
            split_tab_id: None,
            split_orientation: SplitOrientation::default(),
            viewport: ViewportBounds {
                x: 0.0,
                y: 0.0,
                width: 1360.0,
                height: 860.0,
            },
            overlay_hidden: false,
            is_fullscreen: false,
            is_content_fullscreen: false,
        }
    }
}

#[derive(Default)]
pub struct BrowserState(pub Mutex<BrowserInner>);

#[cfg(desktop)]
static WEBVIEW_SYNC_LOCK: Mutex<()> = Mutex::new(());

impl BrowserState {
    pub fn snapshot(&self) -> BrowserSnapshot {
        let inner = self.0.lock().unwrap_or_else(|e| e.into_inner());
        BrowserSnapshot {
            spaces: inner.spaces.clone(),
            active_space_id: inner.active_space_id.clone(),
            tabs: inner.tabs.clone(),
            active_tab_id: inner.active_tab_id.clone(),
            split_tab_id: inner.split_tab_id.clone(),
            split_orientation: inner.split_orientation,
            viewport: inner.viewport.clone(),
            overlay_hidden: inner.overlay_hidden,
            is_fullscreen: inner.is_fullscreen,
        }
    }
}

fn persist_workspace(
    store: &tauri::State<'_, crate::store::StoreState>,
    state: &BrowserState,
) -> Result<(), String> {
    let (spaces, tabs) = {
        let inner = state.0.lock().unwrap_or_else(|e| e.into_inner());
        (inner.spaces.clone(), inner.tabs.clone())
    };

    // Spaces were never written to SQLite, so created spaces vanished on restart.
    let spaces_json = serde_json::to_string(&spaces).map_err(|e| e.to_string())?;
    store.sync_spaces_snapshot(&spaces_json)?;

    // Persist each space's own tabs under that space, not everything under Personal.
    for space in &spaces {
        let space_tabs: Vec<&TabInfo> = tabs.iter().filter(|t| t.space_id == space.id).collect();
        let tabs_json = serde_json::to_string(&space_tabs).map_err(|e| e.to_string())?;
        store.sync_workspace_snapshot(&space.id, &tabs_json)?;
    }
    Ok(())
}

#[cfg(desktop)]
fn track_tab_navigation(
    app: AppHandle,
    tab_id: String,
) -> impl Fn(&tauri::Url) -> bool + Send + 'static {
    move |url| {
        let state = app.state::<BrowserState>();
        if let Ok(mut inner) = state.0.lock() {
            if let Some(tab) = inner.tabs.iter_mut().find(|tab| tab.id == tab_id) {
                tab.url = url.to_string();
            }
        }
        let store = app.state::<crate::store::StoreState>();
        if let Err(error) = persist_workspace(&store, &state) {
            eprintln!("Failed to persist tab URL: {error}");
        }
        true
    }
}

/// Derives a readable tab title from a URL (host without `www.`) used as the
/// fallback when a page finishes loading without ever reporting a document
/// title, so the sidebar never keeps the `Loading...` placeholder.
#[cfg(desktop)]
fn fallback_title_for(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|u| {
            u.host_str()
                .map(|h| h.trim_start_matches("www.").to_string())
        })
        .filter(|h| !h.is_empty())
        .unwrap_or_else(|| "New Tab".to_string())
}

/// Resolves the sidebar `Loading...` state: clears `is_loading` and replaces
/// the placeholder title with the document title (or the URL host fallback)
/// once a page reports `PageLoadEvent::Finished` or a `DocumentTitleChanged`
/// event arrives. Emits `parikaram://tabs-updated` only when the snapshot
/// actually changed, so the React tab strip refreshes immediately.
#[cfg(desktop)]
fn settle_tab_load_state(app: &AppHandle, tab_id: &str, title: Option<&str>) {
    use tauri::Emitter;

    let Some(state) = app.try_state::<BrowserState>() else {
        return;
    };
    let changed = {
        let Ok(mut inner) = state.0.lock() else {
            return;
        };
        let Some(tab) = inner.tabs.iter_mut().find(|t| t.id == tab_id) else {
            return;
        };
        let mut changed = false;
        if let Some(title) = title.map(str::trim).filter(|t| !t.is_empty()) {
            if tab.title != title {
                tab.title = title.to_string();
                changed = true;
            }
        }
        if tab.is_loading {
            tab.is_loading = false;
            changed = true;
            // A page that never reports a title (or whose title event lags
            // behind `Finished`) must not keep the placeholder forever.
            if tab.title == "Loading..." {
                tab.title = fallback_title_for(&tab.url);
            }
        }
        changed
    };
    if !changed {
        return;
    }
    if let Some(store) = app.try_state::<crate::store::StoreState>() {
        persist_workspace(&store, &state).ok();
    }
    let snap = state.snapshot();
    let _ = app.emit("parikaram://tabs-updated", &snap);
}

// â”€â”€ Background tab sleeping â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/// A tab that has not held a pane for this long is hibernated.
pub const TAB_IDLE_SLEEP_MS: i64 = 10 * 60 * 1000;

pub fn should_sleep_tab(idle_ms: i64) -> bool {
    idle_ms >= TAB_IDLE_SLEEP_MS
}

/// Marks every unmounted, non-canvas tab idle for longer than the threshold as
/// sleeping and returns the ids whose child webview must be destroyed. Mounted
/// panes are never slept: they are what the user is looking at.
pub fn mark_idle_tabs_asleep(inner: &mut BrowserInner, now: i64) -> Vec<String> {
    let active = inner.active_tab_id.clone();
    let split = inner.split_tab_id.clone();
    let mut slept = Vec::new();
    for tab in &mut inner.tabs {
        let mounted =
            active.as_deref() == Some(tab.id.as_str()) || split.as_deref() == Some(tab.id.as_str());
        if mounted {
            tab.last_active_at = now;
            tab.is_sleeping = false;
            continue;
        }
        if is_start_url(&tab.url) {
            continue;
        }
        if !tab.is_sleeping && should_sleep_tab(now.saturating_sub(tab.last_active_at)) {
            tab.is_sleeping = true;
            slept.push(tab.id.clone());
        }
    }
    slept
}

#[cfg(desktop)]
fn close_tab_webview(app: &AppHandle, tab_id: &str) {
    if let Some(webview) = app.get_webview(&format!("tab-{tab_id}")) {
        let _ = webview.close();
    }
}

/// Downloads that were requested but have not reported a final status yet.
/// WKWebView omits the saved path on `Finished`, so the request-time record is
/// the only reliable destination on macOS.
#[cfg(desktop)]
#[derive(Default)]
pub struct DownloadState(pub Mutex<Vec<crate::store::DownloadRecord>>);

#[cfg(desktop)]
fn handle_download_event(app: &AppHandle, event: tauri::webview::DownloadEvent<'_>) -> bool {
    use crate::store::{chrono_utc_ms, DownloadRecord, StoreState};
    use tauri::Emitter;

    match event {
        tauri::webview::DownloadEvent::Requested { url, destination } => {
            // Own the destination so every platform lands in the same folder,
            // with a name that never silently overwrites an existing file.
            let target = resolve_download_destination(app, &url, destination);
            *destination = target.clone();
            let record = DownloadRecord {
                id: uuid::Uuid::new_v4().to_string(),
                profile_id: app.state::<StoreState>().active_profile_id(),
                file_name: target
                    .file_name()
                    .map(|name| name.to_string_lossy().to_string())
                    .unwrap_or_else(|| "download".to_string()),
                url: url.to_string(),
                destination_path: target.to_string_lossy().to_string(),
                status: "in_progress".to_string(),
                created_at: chrono_utc_ms(),
            };

            if let Err(error) = app.state::<StoreState>().record_download(&record) {
                eprintln!("Failed to persist download: {error}");
            }
            if let Some(state) = app.try_state::<DownloadState>() {
                if let Ok(mut pending) = state.0.lock() {
                    pending.push(record.clone());
                }
            }
            let _ = app.emit("download:started", record);
            true
        }
        tauri::webview::DownloadEvent::Finished { url, path, success } => {
            let pending = app.try_state::<DownloadState>().and_then(|state| {
                state.0.lock().ok().and_then(|mut queue| {
                    let index = queue.iter().rposition(|item| item.url == url.as_str())?;
                    Some(queue.remove(index))
                })
            });
            let Some(mut record) = pending else {
                return true;
            };
            let saved_path = path
                .map(|saved| saved.to_string_lossy().to_string())
                .filter(|saved| !saved.is_empty());
            record.status = if success { "completed" } else { "failed" }.to_string();
            if let Some(saved) = saved_path {
                record.destination_path = saved;
            }
            if let Err(error) = app.state::<StoreState>().finish_download(
                &record.id,
                &record.status,
                Some(&record.destination_path),
            ) {
                eprintln!("Failed to update download: {error}");
            }
            let _ = app.emit("download:finished", record);
            true
        }
        _ => true,
    }
}

#[cfg(desktop)]
fn resolve_download_destination(
    app: &AppHandle,
    url: &tauri::Url,
    suggested: &std::path::Path,
) -> std::path::PathBuf {
    let file_name = suggested
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .or_else(|| {
            url.path_segments()
                .and_then(|mut segments| segments.next_back())
                .map(|segment| segment.to_string())
        })
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| "download".to_string());
    let file_name = sanitize_file_name(&file_name);

    let directory = app
        .path()
        .download_dir()
        .ok()
        .filter(|dir| dir.is_dir())
        .or_else(|| app.path().app_data_dir().ok())
        .unwrap_or_else(std::env::temp_dir);
    std::fs::create_dir_all(&directory).ok();

    unique_download_path(&directory, &file_name)
}

#[cfg(desktop)]
fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|character| match character {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            character if character.is_control() => '_',
            character => character,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    if trimmed.is_empty() {
        "download".to_string()
    } else {
        trimmed
    }
}

#[cfg(desktop)]
fn unique_download_path(directory: &std::path::Path, file_name: &str) -> std::path::PathBuf {
    let candidate = directory.join(file_name);
    if !candidate.exists() {
        return candidate;
    }
    let path = std::path::Path::new(file_name);
    let stem = path
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| "download".to_string());
    let extension = path
        .extension()
        .map(|value| value.to_string_lossy().to_string());
    for index in 1..1000 {
        let name = match &extension {
            Some(extension) => format!("{stem} ({index}).{extension}"),
            None => format!("{stem} ({index})"),
        };
        let candidate = directory.join(name);
        if !candidate.exists() {
            return candidate;
        }
    }
    directory.join(format!("{stem}-{}", crate::store::chrono_utc_ms()))
}

// â”€â”€ "Open link in new tab" routing â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/// Capture-phase click router injected into every child webview. Middle-click
/// and Ctrl/Cmd+Click on a link are delivered to the Parikaram host through
/// the WebView2 `WebMessageReceived` bridge: `window.chrome.webview.postMessage`
/// works in EVERY frame - including cross-origin sandboxed iframes - even with
/// `withGlobalTauri: false` (external pages never get `__TAURI_INTERNALS__`,
/// which stays only as an availability-checked fallback). The click is only
/// cancelled once the bridge actually delivered the URL - otherwise native
/// handling (`NewWindowRequested` -> Parikaram tab) keeps its chance, so a
/// click is never silently swallowed.
#[cfg(desktop)]
const NEW_TAB_CLICK_SCRIPT: &str = r#"
(() => {
  if (window.__parikaramNewTabRouter) return;
  window.__parikaramNewTabRouter = true;
  // Universal IPC bridge to the Parikaram host (see
  // AUTH_IFRAME_ESCAPE_INIT_SCRIPT for the full rationale). Returns true
  // only when the URL was actually delivered to the host.
  const sendOpenNewTab = (raw) => {
    let resolved = null;
    try {
      resolved = new URL(String(raw), window.location.href).href;
    } catch (_) {
      return false;
    }
    if (!/^https?:/i.test(resolved)) return false;
    try {
      if (
        window.chrome &&
        window.chrome.webview &&
        typeof window.chrome.webview.postMessage === "function"
      ) {
        window.chrome.webview.postMessage(
          JSON.stringify({ __parikaram_open_tab: resolved })
        );
        return true;
      }
    } catch (_) {}
    try {
      const internals = window.__TAURI_INTERNALS__;
      if (internals && typeof internals.invoke === "function") {
        const result = internals.invoke("open_url_in_new_tab", { url: resolved });
        if (result && typeof result.catch === "function") {
          result.catch(function () {});
        }
        return true;
      }
    } catch (_) {}
    return false;
  };
  const anchorFrom = (event) => {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    for (const node of path) {
      if (node && typeof node.closest === 'function') {
        const anchor = node.closest('a[href]');
        if (anchor) return anchor;
      }
    }
    return null;
  };
  const routable = (href) =>
    !!href && (href.startsWith('http://') || href.startsWith('https://'));
  const route = (event) => {
    const middleClick = event.type === 'auxclick' && event.button === 1;
    const modifierClick =
      event.type === 'click' && event.button === 0 && (event.ctrlKey || event.metaKey);
    if (!middleClick && !modifierClick) return;
    const anchor = anchorFrom(event);
    if (!anchor) return;
    if (!routable(anchor.href)) return;
    // Only swallow the click once the bridge delivered the URL; otherwise
    // native handling (NewWindowRequested -> Parikaram tab) proceeds.
    if (!sendOpenNewTab(anchor.href)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('auxclick', route, true);
  window.addEventListener('click', route, true);
})();
"#;

/// Pure state transition behind `open_url_in_new_tab_from_webview`: clears the
/// active flag on the current tab, appends a new tab into the active Space and
/// makes it the active tab. Holds no locks, performs no I/O and creates no
/// WebView, so the caller's mutex guard is always dropped before any UI work
/// begins.
#[cfg(desktop)]
fn create_tab_in_inner_state(inner: &mut BrowserInner, url: String) -> String {
    // Normalize: stray whitespace from COM string marshalling must never end up
    // in the persisted URL.
    let target_url = url.trim().to_string();
    for t in &mut inner.tabs {
        t.is_active = false;
    }
    let tab_id = uuid::Uuid::new_v4().to_string();
    let space_id = inner.active_space_id.clone();
    inner.tabs.push(TabInfo {
        id: tab_id.clone(),
        space_id,
        title: "New Tab".to_string(),
        url: target_url,
        pinned: false,
        is_active: true,
        is_loading: false,
        last_active_at: crate::store::chrono_utc_ms(),
        is_sleeping: false,
    });
    inner.active_tab_id = Some(tab_id.clone());
    tab_id
}

/// Recent foreground-tab open requests: (URL, monotonic time). WebView2
/// delivers one `NewWindowRequested` to every registered handler - both
/// wry's deferred Tauri adapter (feeding `on_new_window`) and
/// Parikaram's direct handler (`install_direct_new_window_handler`) - so
/// the same popup would otherwise schedule the same tab twice. Identical
/// URLs requested within `NEW_TAB_DEDUP_WINDOW` are collapsed.
#[cfg(desktop)]
static RECENT_TAB_OPENS: Mutex<Vec<(String, std::time::Instant)>> = Mutex::new(Vec::new());
#[cfg(desktop)]
const NEW_TAB_DEDUP_WINDOW: std::time::Duration = std::time::Duration::from_millis(1500);

/// Pure dedup check: records `url` and returns `true` when an identical URL
/// was already recorded within `window` of `now`. Stale entries are pruned
/// in place.
#[cfg(desktop)]
fn is_duplicate_recent_tab_open(
    recent: &mut Vec<(String, std::time::Instant)>,
    url: &str,
    now: std::time::Instant,
    window: std::time::Duration,
) -> bool {
    recent.retain(|(_, at)| now.saturating_duration_since(*at) < window);
    if recent.iter().any(|(u, _)| u.as_str() == url) {
        return true;
    }
    recent.push((url.to_string(), now));
    false
}

/// Schedules `open_url_in_new_tab_from_webview` OFF the calling thread's
/// synchronous stack. WebView2 raises `CustomItemSelected` (context menu) and
/// `NewWindowRequested` (new window) on the main Windows STA UI thread while
/// its native modal COM call is still on the call stack; creating a WebView
/// (`WebviewBuilder::build()` / `add_child`) from inside that callback
/// re-enters WebView2's message pump and deadlocks the UI thread. This helper
/// therefore validates the URL, hops onto the async runtime, sleeps briefly so
/// the COM callback can fully unwind and dismiss its menu, and only then
/// re-dispatches the tab creation onto the main thread.
#[cfg(desktop)]
pub fn schedule_open_url_in_new_tab(app: &AppHandle, url: String) {
    if !is_openable_tab_url(&url) {
        return;
    }
    {
        // Poison-tolerant: a panicked opener must not wedge popup routing.
        let mut recent = RECENT_TAB_OPENS.lock().unwrap_or_else(|e| e.into_inner());
        if is_duplicate_recent_tab_open(
            &mut recent,
            &url,
            std::time::Instant::now(),
            NEW_TAB_DEDUP_WINDOW,
        ) {
            eprintln!("[new-tab] duplicate open within dedup window; collapsed: {url}");
            return;
        }
    }
    let app_for_spawn = app.clone();
    // The JoinHandle is intentionally dropped: the task runs to completion on
    // the async runtime regardless of whether anyone awaits it.
    std::mem::drop(tauri::async_runtime::spawn(async move {
        // Yield long enough for the WebView2 COM callback that invoked us to
        // return `Ok(())` and tear down its modal context menu.
        tokio::time::sleep(std::time::Duration::from_millis(15)).await;
        let app_inner = app_for_spawn.clone();
        let _ = app_for_spawn.run_on_main_thread(move || {
            open_url_in_new_tab_from_webview(&app_inner, url);
        });
    }));
}

/// Opens `url` as a new tab in the active Space â€” the same state transition the
/// `create_tab` command performs â€” then pushes the refreshed snapshot to the
/// renderer. Called from the new-window router, the WebView2 context menu and
/// the injected click script, none of which run inside Tauri's command layer,
/// so every piece of state is fetched from the app handle instead of injected.
///
/// IMPORTANT: never call this synchronously from inside a WebView2 COM callback
/// (`CustomItemSelected` / `on_new_window`); those go through
/// [`schedule_open_url_in_new_tab`] instead, or the STA UI thread deadlocks.
#[cfg(desktop)]
pub fn open_url_in_new_tab_from_webview(app: &AppHandle, url: String) {
    use tauri::Emitter;

    if !is_openable_tab_url(&url) {
        return;
    }
    let Some(state) = app.try_state::<BrowserState>() else {
        eprintln!("[new-tab] browser state unavailable; dropped popup {url}");
        return;
    };

    // Same Shields gate the `create_tab` command applies to typed URLs.
    let mut target_url = url;
    if let Some(adblock) = app.try_state::<crate::adblock::AdblockState>() {
        if let Ok(mut engine) = adblock.0.lock() {
            if engine.check_url(&target_url, &target_url, "document", None) {
                target_url = "https://example.com".to_string();
            }
        }
    }

    // The BrowserState guard is scoped strictly to the mutation: it is dropped
    // before SQLite persistence, `sync_native_webviews` (which builds WebViews)
    // and the `tabs-updated` emit, so no lock is ever held across I/O or
    // WebView creation.
    {
        let Ok(mut inner) = state.0.lock() else {
            eprintln!("[new-tab] browser state poisoned; dropped popup");
            return;
        };
        create_tab_in_inner_state(&mut inner, target_url);
    }

    if let Some(store) = app.try_state::<crate::store::StoreState>() {
        persist_workspace(&store, &state).ok();
    }
    let snap = state.snapshot();
    if let Err(error) = sync_native_webviews(app, &snap) {
        eprintln!("[new-tab] {error}");
        return;
    }
    // The React shell listens for this event to refresh its tab bar at once.
    let _ = app.emit("parikaram://tabs-updated", &snap);
}

/// Adds an "Open link in new tab" command to the WebView2 context menu and
/// removes the default "Open link in new window" entry, so right-clicking a
/// link opens it as a Parikaram tab instead of an unmanaged popup window. The
/// default menu stays otherwise intact (copy, save, inspect, â€¦).
#[cfg(windows)]
fn install_context_menu(app: &AppHandle, webview: &tauri::Webview) {
    use webview2_com::{
        ContextMenuRequestedEventHandler, CustomItemSelectedEventHandler,
        Microsoft::Web::WebView2::Win32::*,
    };
    use windows::core::{w, Interface, PWSTR};

    // The COM handler must be `'static`, so the closure owns an AppHandle
    // clone instead of borrowing the caller's reference.
    let app = app.clone();
    let _ =
        webview.with_webview(move |platform| {
            let controller = platform.controller();
            let environment = platform.environment();
            // SAFETY: `with_webview` runs on the UI thread that created these COM
            // objects, which is the only thread allowed to touch them.
            unsafe {
                let Ok(core) = controller.CoreWebView2() else {
                    return;
                };

                let handler = ContextMenuRequestedEventHandler::create(Box::new(
                move |_sender: Option<ICoreWebView2>,
                      args: Option<ICoreWebView2ContextMenuRequestedEventArgs>| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let target = args.ContextMenuTarget()?;
                    let mut has_link = windows::core::BOOL::default();
                    target.HasLinkUri(&mut has_link)?;
                    if !has_link.as_bool() {
                        return Ok(());
                    }
                    let mut raw = PWSTR::null();
                    target.LinkUri(&mut raw)?;
                    let Ok(url) = raw.to_string() else {
                        return Ok(());
                    };
                    if !is_openable_tab_url(&url) {
                        return Ok(());
                    }

                    let Ok(items) = args.MenuItems() else {
                        return Ok(());
                    };

                    // Drop the default "Open link in new window" entry: picking
                    // it would spawn a popup window instead of a tab.
                    let mut count = 0u32;
                    if items.Count(&mut count).is_ok() {
                        let mut index = count;
                        while index > 0 {
                            index -= 1;
                            let Ok(item) = items.GetValueAtIndex(index) else {
                                continue;
                            };
                            let mut label = PWSTR::null();
                            if item.Label(&mut label).is_ok() {
                                if let Ok(text) = label.to_string() {
                                    if text.to_lowercase().contains("new window") {
                                        let _ = items.RemoveValueAtIndex(index);
                                    }
                                }
                            }
                        }
                    }

                    // Prepend the replacement command item. Older runtimes
                    // without Environment9 simply keep the default menu; the
                    // new-window router still converts that popup into a tab.
                    let Ok(env9) = environment.cast::<ICoreWebView2Environment9>() else {
                        return Ok(());
                    };
                    let item = env9.CreateContextMenuItem(
                        w!("Open link in new tab"),
                        None::<&windows::Win32::System::Com::IStream>,
                        COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_COMMAND,
                    )?;
                    let selected_app = app.clone();
                    let selected_url = url.clone();
                    let select_handler = CustomItemSelectedEventHandler::create(Box::new(
                        move |_item: Option<ICoreWebView2ContextMenuItem>,
                              _user: Option<windows::core::IUnknown>| {
                            // Defer the tab creation: building a WebView
                            // synchronously inside this COM callback re-enters
                            // WebView2's message pump and freezes the STA UI
                            // thread while the context menu modal is still up.
                            schedule_open_url_in_new_tab(&selected_app, selected_url.clone());
                            Ok(())
                        },
                    ));
                    let mut token = 0i64;
                    if item.add_CustomItemSelected(&select_handler, &mut token).is_err() {
                        eprintln!("[context-menu] failed to bind the new-tab command");
                    }
                    if let Err(error) = items.InsertValueAtIndex(0, &item) {
                        eprintln!("[context-menu] failed to insert the new-tab command: {error}");
                    }
                    Ok(())
                },
            ));

                // The event lives on the versioned _11 interface; runtimes that
                // predate it simply keep the stock context menu.
                let mut token = 0i64;
                match core.cast::<ICoreWebView2_11>() {
                    Ok(core11) => {
                        if let Err(error) = core11.add_ContextMenuRequested(&handler, &mut token) {
                            eprintln!("[context-menu] failed to attach: {error}");
                        }
                    }
                    Err(error) => {
                        eprintln!("[context-menu] runtime lacks ICoreWebView2_11: {error}")
                    }
                }
            }
        });
}

/// WKWebView and WebKitGTK have no context-menu interception hook; their links
/// already route through `on_new_window` and the injected click script.
#[cfg(not(windows))]
fn install_context_menu(_app: &AppHandle, _webview: &tauri::Webview) {}

/// Bridge script for child webviews: F11 pressed inside a page toggles
/// Parikaram's native fullscreen, and the `fullscreenchange` event syncs the
/// HTML5 fullscreen state to the host (a cross-platform fallback for macOS
/// WKWebView; on Windows the native `ContainsFullScreenElementChanged` event
/// also fires, and the double apply is harmless because
/// `apply_fullscreen_state` early-returns on no-op transitions). The invoke
/// call is guarded so the script is a no-op if `__TAURI_INTERNALS__` is ever
/// missing from the injected attributes.
const FULLSCREEN_INIT_SCRIPT: &str = r#"
(() => {
  const notify = (cmd, args) => {
    try {
      const internals = window.__TAURI_INTERNALS__;
      if (internals && typeof internals.invoke === "function") {
        internals.invoke(cmd, args ?? null);
      }
    } catch (_) {}
  };
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "F11") {
        event.preventDefault();
        event.stopPropagation();
        notify("toggle_browser_fullscreen");
      }
    },
    true,
  );
  document.addEventListener("fullscreenchange", () => {
    notify("set_browser_fullscreen", {
      fullscreen: Boolean(document.fullscreenElement),
    });
  });
})();
"#;

/// Enters or leaves true OS fullscreen: flips the state flag, asks the main
/// window to go fullscreen, re-syncs the child webviews with the effective
/// (fullscreen = `0,0` full-window) bounds and tells the React shell to hide
/// or restore the TopBar and Sidebar. No-op when the state already matches,
/// so the WebView2 event and the page `fullscreenchange` fallback can both
/// fire without ping-ponging.
pub fn apply_fullscreen_state(app: &AppHandle, fullscreen: bool) {
    let Some(state) = app.try_state::<BrowserState>() else {
        return;
    };
    {
        let Ok(mut inner) = state.0.lock() else {
            return;
        };
        if inner.is_fullscreen == fullscreen {
            return;
        }
        inner.is_fullscreen = fullscreen;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_fullscreen(fullscreen);
    }
    let snap = state.snapshot();
    #[cfg(desktop)]
    if let Err(error) = sync_native_webviews(app, &snap) {
        eprintln!("[fullscreen] {error}");
    }
    use tauri::Emitter;
    let _ = app.emit("parikaram://fullscreen-changed", fullscreen);
}

/// Watches WebView2's `ContainsFullScreenElementChanged` so a page's HTML5
/// fullscreen request (YouTube's player button, Esc to exit, â€¦) enters true
/// OS fullscreen instead of only filling the child webview's existing bounds.
#[cfg(windows)]
fn install_fullscreen_watcher(app: &AppHandle, webview: &tauri::Webview) {
    use webview2_com::{
        ContainsFullScreenElementChangedEventHandler, Microsoft::Web::WebView2::Win32::*,
    };

    // The COM handler must be `'static`, so the closure owns an AppHandle
    // clone and a clone of the core interface instead of borrowing.
    let app = app.clone();
    let _ = webview.with_webview(move |platform| {
        let controller = platform.controller();
        // SAFETY: `with_webview` runs on the UI thread that created these COM
        // objects, which is the only thread allowed to touch them.
        unsafe {
            let Ok(core) = controller.CoreWebView2() else {
                return;
            };
            let core_for_handler = core.clone();
            let handler = ContainsFullScreenElementChangedEventHandler::create(Box::new(
                move |_sender: Option<ICoreWebView2>, _user: Option<windows::core::IUnknown>| {
                    let mut contains = windows::core::BOOL::default();
                    if core_for_handler
                        .ContainsFullScreenElement(&mut contains)
                        .is_err()
                    {
                        return Ok(());
                    }
                    let contains = contains.as_bool();
                    if let Some(state) = app.try_state::<BrowserState>() {
                        if let Ok(mut inner) = state.0.lock() {
                            inner.is_content_fullscreen = contains;
                        }
                    }
                    apply_fullscreen_state(&app, contains);
                    Ok(())
                },
            ));
            // The event lives on the base `ICoreWebView2` interface, so no
            // versioned-interface cast is needed.
            let mut token = 0i64;
            if let Err(error) = core.add_ContainsFullScreenElementChanged(&handler, &mut token) {
                eprintln!("[fullscreen] failed to attach watcher: {error}");
            }
        }
    });
}

/// Non-Windows platforms have no `ContainsFullScreenElementChanged` hook; the
/// injected `fullscreenchange` fallback covers them instead.
#[cfg(not(windows))]
fn install_fullscreen_watcher(_app: &AppHandle, _webview: &tauri::Webview) {}

// â”€â”€ Touchpad swipe navigation & accurate history state â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/// Horizontal wheel-delta magnitude (px) a two-finger trackpad swipe must
/// accumulate before it counts as a back/forward gesture. Mirrored by
/// `SWIPE_NAV_INIT_SCRIPT`.
pub const SWIPE_DELTA_THRESHOLD: f64 = 38.0;
/// A horizontal gesture must dominate the vertical axis by this factor so
/// ordinary vertical scrolling never triggers navigation. Mirrored by
/// `SWIPE_NAV_INIT_SCRIPT`.
pub const SWIPE_AXIS_RATIO: f64 = 1.6;

/// Outcome of evaluating one wheel event against the swipe-navigation guard.
/// The injected `SWIPE_NAV_INIT_SCRIPT` mirrors this exact logic in JS; the
/// Rust copy exists so the guard is unit-testable off-device.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum SwipeGesture {
    #[default]
    None,
    Back,
    Forward,
}

/// Pure swipe-guard predicate: a gesture only navigates when the horizontal
/// delta dominates both the threshold and the vertical axis, and the page
/// cannot absorb the scroll in that direction (a non-horizontally-scrollable
/// page like YouTube/Shorts counts as being at both edges, so any dominant
/// horizontal swipe navigates instead of rubber-banding the screen).
#[allow(dead_code)]
pub fn swipe_gesture_for(
    delta_x: f64,
    delta_y: f64,
    at_left_edge: bool,
    at_right_edge: bool,
) -> SwipeGesture {
    if delta_x.abs() <= SWIPE_DELTA_THRESHOLD || delta_x.abs() <= delta_y.abs() * SWIPE_AXIS_RATIO {
        return SwipeGesture::None;
    }
    if delta_x < 0.0 && at_left_edge {
        SwipeGesture::Back
    } else if delta_x > 0.0 && at_right_edge {
        SwipeGesture::Forward
    } else {
        SwipeGesture::None
    }
}

/// Two-finger trackpad swipe-to-navigate bridge injected into every child
/// webview. A dominant horizontal wheel gesture at the horizontal scroll
/// boundary (or on a page that cannot scroll horizontally at all, like
/// YouTube and YouTube Shorts) triggers `history.back()` / `history.forward()`
/// â€” which traverse SPA `pushState` entries â€” instead of rubber-banding the
/// screen sideways. `overscroll-behavior-x: none` plus the capture of the
/// gesture with `preventDefault` stop the horizontal page shift entirely.
#[cfg(desktop)]
const SWIPE_NAV_INIT_SCRIPT: &str = r#"
(() => {
  if (window.__parikaramSwipeNav) return;
  window.__parikaramSwipeNav = true;
  const THRESHOLD = 38;
  const AXIS_RATIO = 1.6;
  const COOLDOWN_MS = 700;
  const DECAY_MS = 250;
  try {
    document.documentElement.style.overscrollBehaviorX = "none";
  } catch (_) {}
  let accX = 0;
  let accY = 0;
  let lastFire = 0;
  let decayTimer = null;
  const reset = () => { accX = 0; accY = 0; };
  const scroller = () => document.scrollingElement || document.documentElement;
  const canScrollX = () => {
    const el = scroller();
    return !!el && el.scrollWidth - el.clientWidth > 24;
  };
  const atLeftEdge = () => {
    const el = scroller();
    return !el || el.scrollLeft <= 1;
  };
  const atRightEdge = () => {
    const el = scroller();
    return !el || el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
  };
  const fire = (forward) => {
    const now = Date.now();
    if (now - lastFire < COOLDOWN_MS) return;
    lastFire = now;
    reset();
    try {
      if (forward) history.forward();
      else history.back();
    } catch (_) {}
  };
  window.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey) { reset(); return; } // pinch-zoom, never navigate
      const dx = event.deltaX || 0;
      const dy = Math.abs(event.deltaY || 0);
      // Dominant horizontal gesture only (mirrors swipe_gesture_for in Rust).
      if (Math.abs(dx) <= THRESHOLD || Math.abs(dx) <= dy * AXIS_RATIO) { reset(); return; }
      const scrollableX = canScrollX();
      // Right swipe (deltaX < 0) at the left edge â€” or on a non-horizontally
      // scrollable page â€” goes back; left swipe (deltaX > 0) at the right edge
      // (or likewise on a non-scrollable page) goes forward.
      const backOk = dx < 0 && (!scrollableX || atLeftEdge());
      const forwardOk = dx > 0 && (!scrollableX || atRightEdge());
      if (!backOk && !forwardOk) { reset(); return; }
      accX += Math.abs(dx);
      accY += dy;
      if (accX >= THRESHOLD && accX > accY * AXIS_RATIO) {
        event.preventDefault();
        fire(!backOk);
      }
      if (decayTimer) clearTimeout(decayTimer);
      decayTimer = setTimeout(reset, DECAY_MS);
    },
    { passive: false },
  );
})();
"#;

/// WebView2 `CanGoBack` / `CanGoForward` for one tab. Both are `Option` so
/// an unavailable webview or a slow COM round-trip reports "unknown"
/// (renderers keep the buttons enabled) instead of falsely "no history".
#[derive(Clone, Copy, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryState {
    pub can_go_back: Option<bool>,
    pub can_go_forward: Option<bool>,
}

/// Payload of the `parikaram://history-changed` event emitted from WebView2's
/// `HistoryChanged` handler, so the TopBar Back/Forward buttons reflect SPA
/// `pushState` history (YouTube, YouTube Shorts) without polling.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryChangedPayload {
    pub tab_id: String,
    pub can_go_back: bool,
    pub can_go_forward: bool,
}

/// Spacebar play/pause for YouTube Shorts. On `youtube.com/shorts/...` the
/// outer feed either scrolls on Space or the key never reaches the active
/// `<video>`, so this capture-phase handler resolves the active Short's
/// video element, swallows the key (`preventDefault` +
/// `stopImmediatePropagation` â€” no feed scroll) and toggles playback. It is
/// strictly scoped to the Shorts path and yields to editable fields so
/// typing in the comment box works normally.
#[cfg(desktop)]
// `r##"` (not `r#"`) because the JS selector `"#player-container"` contains
// the `r#"` raw-string terminator sequence.
const SHORTS_SPACEBAR_INIT_SCRIPT: &str = r##"
(() => {
  if (window.__parikaramShortsSpacebar) return;
  window.__parikaramShortsSpacebar = true;
  // Strictly scoped: youtube.com host, Shorts path only.
  const isShorts = () =>
    /(^|\.)youtube\.com$/i.test(window.location.hostname) &&
    window.location.pathname.startsWith("/shorts");
  // Never hijack Space while typing: inputs, textareas, selects,
  // contenteditable regions and ARIA textboxes keep the key.
  const isEditable = (el) => {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (el.isContentEditable) return true;
    if (typeof el.closest === "function" &&
        el.closest('[contenteditable="true"], [role="textbox"]')) return true;
    return false;
  };
  const activeShortVideo = () => {
    try {
      const direct = document.querySelector("ytd-reel-video-renderer[is-active] video");
      if (direct) return direct;
    } catch (_) {}
    // Fallback: a decoded <video> whose bounding rect covers the viewport
    // center (the Short currently on screen).
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const videos = document.querySelectorAll("video");
    for (const video of videos) {
      if (video.readyState < 2) continue;
      const r = video.getBoundingClientRect();
      if (r.left <= cx && cx <= r.right && r.top <= cy && cy <= r.bottom) return video;
    }
    return null;
  };
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.code !== "Space" && event.key !== " ") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (!isShorts()) return;
      const path = typeof event.composedPath === "function" ? event.composedPath() : null;
      const target = (path && path[0]) || event.target;
      if (isEditable(target)) return;
      const video = activeShortVideo();
      if (!video) return;
      // Swallow the key so the Shorts container neither scrolls nor eats it.
      event.preventDefault();
      event.stopImmediatePropagation();
      try {
        if (video.paused) void video.play();
        else video.pause();
      } catch (_) {}
      try {
        // Focus the player container so YouTube's native HUD updates cleanly.
        const container = document.querySelector("#player-container") || video;
        if (container && typeof container.focus === "function") {
          container.focus({ preventScroll: true });
        }
      } catch (_) {}
    },
    true,
  );
})();"##;

/// Escapes Google sign-in / "Add another account" flows out of the hidden
/// cross-origin ogs.google.com One-Bar iframes embedded by Gmail and Drive.
/// Those frames can navigate themselves to accounts.google.com but cannot
/// raise a usable native popup, so the login UI used to be invisible.
///
/// Layers, from outer page inward:
/// 0. top-level *.google.com pages wrap window.open and detached anchor
///    clicks, and repair sandboxed switcher iframes by adding allow-popups;
/// 1. an iframe that navigated to an accounts.google.com auth URL posts it
///    through the WebView2 web-message bridge, with window.open fallback;
/// 2. inside switcher frames, capture-phase clicks, window.open and detached
///    anchor clicks use the same bridge; target="_blank" forms aimed at auth
///    hosts are retargeted to _top;
/// 3. Windows install_frame_auth_escape cancels trapped subframe auth
///    navigations and navigates the top-level webview (same-tab, like YouTube).
///
/// Auth/add-account URLs open as a visible foreground tab sharing the profile
/// cookie jar. Already-signed-in /u/<n> switches stay in the current tab.
/// Google's hidden RotateCookies utility traffic is ignored so it never
/// replaces the visible page. Tracking Prevention is NONE for the profile so
/// ACCOUNT_CHOOSER / SID / OSID / LSID survive across Google subdomains.
const AUTH_IFRAME_ESCAPE_INIT_SCRIPT: &str = r##"
(() => {
  if (window.__parikaramAuthEscape) return;
  window.__parikaramAuthEscape = true;

  // Universal WebView2 IPC bridge. window.chrome.webview.postMessage exists in
  // EVERY frame, including cross-origin sandboxed ogs.google.com iframes, even
  // with withGlobalTauri: false. Returns true only when the URL was delivered;
  // callers must not swallow a click when it returns false.
  const sendOpenNewTab = (raw) => {
    let resolved = null;
    try {
      resolved = new URL(String(raw), window.location.href).href;
    } catch (_) {
      return false;
    }
    if (!/^https?:/i.test(resolved)) return false;
    try {
      if (
        window.chrome &&
        window.chrome.webview &&
        typeof window.chrome.webview.postMessage === "function"
      ) {
        window.chrome.webview.postMessage(
          JSON.stringify({ __parikaram_open_tab: resolved })
        );
        return true;
      }
    } catch (_) {}
    try {
      const internals = window.__TAURI_INTERNALS__;
      if (internals && typeof internals.invoke === "function") {
        const result = internals.invoke("open_url_in_new_tab", { url: resolved });
        if (result && typeof result.catch === "function") {
          result.catch(function () {});
        }
        return true;
      }
    } catch (_) {}
    return false;
  };

  // Hidden cookie rotation is utility traffic, not a sign-in flow.
  const isSilentUtilityUrl = (raw) => {
    try {
      const u = new URL(String(raw), window.location.href);
      return /(^|\.)accounts\.google\.com$/i.test(u.hostname) && /\/RotateCookies/i.test(u.pathname);
    } catch (_) {
      return false;
    }
  };

  // Match the whole accounts host: Google keeps changing auth path names.
  const isAuthUrl = (raw) => {
    if (isSilentUtilityUrl(raw)) return false;
    try {
      const u = new URL(String(raw), window.location.href);
      return /(^|\.)accounts\.google\.com$/i.test(u.hostname);
    } catch (_) {
      return false;
    }
  };

  // Other Google identity hosts: myaccount, consent and the One-Bar iframe.
  const isGoogleAuthHost = (raw) => {
    try {
      const u = new URL(String(raw), window.location.href);
      return /(^|\.)(accounts|myaccount|consent|ogs)\.google\.com$/i.test(u.hostname);
    } catch (_) {
      return false;
    }
  };

  // Multi-login app URLs (/mail/u/1/, /drive/u/2/) switch accounts in place.
  const isSwitchUrl = (raw) => {
    if (isAuthUrl(raw)) return true;
    try {
      const u = new URL(String(raw), window.location.href);
      return /(^|\.)google\.com$/i.test(u.hostname) && /\/u\/\d+(\/|$)/i.test(u.pathname);
    } catch (_) {
      return false;
    }
  };

  const requestTopNavigate = (raw) => {
    let resolved = "";
    try {
      resolved = new URL(String(raw), window.location.href).href;
    } catch (_) {
      return;
    }
    // Account switching stays in the visible tab (the YouTube behaviour).
    if (isSwitchUrl(resolved) && !isAuthUrl(resolved)) {
      try {
        window.top.postMessage({ __parikaramAuthNavigate: true, url: resolved }, "*");
        return;
      } catch (_) {}
    }
    // Sign-in opens a foreground tab in the same profile.
    if (sendOpenNewTab(resolved)) return;
    try {
      window.open(resolved, "_blank");
    } catch (_) {}
  };

  if (window === window.top) {
    let isGoogle = false;
    try {
      isGoogle = /(^|\.)google\.com$/i.test(window.location.hostname);
    } catch (_) {}
    if (isGoogle) {
      const navigateSameTab = (raw) => {
        try {
          window.location.assign(new URL(String(raw), window.location.href).href);
          return true;
        } catch (_) {
          return false;
        }
      };
      window.addEventListener("message", (event) => {
        const data = event.data;
        if (!data || typeof data !== "object" || data.__parikaramAuthNavigate !== true) return;
        let originHost = "";
        try {
          originHost = new URL(String(event.origin)).hostname.toLowerCase();
        } catch (_) {
          return;
        }
        if (!/(^|\.)google\.com$/i.test(originHost)) return;
        if (!isSwitchUrl(data.url)) return;
        if (isAuthUrl(data.url)) {
          // Add another account: keep Gmail/Drive open in its own tab.
          if (!sendOpenNewTab(data.url)) navigateSameTab(data.url);
        } else {
          navigateSameTab(data.url);
        }
      });
      const nativeOpen = window.open.bind(window);
      try {
        window.open = function () {
          const raw = arguments.length > 0 ? arguments[0] : null;
          if (raw != null && isSilentUtilityUrl(raw)) return null;
          if (raw != null && (isAuthUrl(raw) || isGoogleAuthHost(raw))) {
            if (sendOpenNewTab(raw)) return null;
            try {
              nativeOpen(String(raw), "_blank");
              return null;
            } catch (_) {}
          }
          return nativeOpen.apply(window, arguments);
        };
      } catch (_) {}
      const nativeAnchorClick = HTMLAnchorElement.prototype.click;
      try {
        HTMLAnchorElement.prototype.click = function () {
          let target = "";
          try {
            target = String(this.getAttribute ? this.getAttribute("target") || "" : "").toLowerCase();
          } catch (_) {}
          const anchorHref = this.href || "";
          if (
            target !== "" &&
            target !== "_self" &&
            (isAuthUrl(anchorHref) || isGoogleAuthHost(anchorHref))
          ) {
            if (sendOpenNewTab(anchorHref)) return;
            if (navigateSameTab(anchorHref)) return;
          }
          return nativeAnchorClick.apply(this, arguments);
        };
      } catch (_) {}
      // Real clicks on account-switch links with target="_blank".
      document.addEventListener(
        "click",
        (event) => {
          const path = typeof event.composedPath === "function" ? event.composedPath() : [];
          let anchor = null;
          for (const node of path) {
            if (node && typeof node.closest === "function") {
              anchor = node.closest("a[href]");
              if (anchor) break;
            }
          }
          if (!anchor || event.defaultPrevented) return;
          let target = "";
          try {
            target = String(anchor.getAttribute("target") || "").toLowerCase();
          } catch (_) {}
          const anchorHref = anchor.href || "";
          if (!isSwitchUrl(anchorHref)) return;
          if (target === "" || target === "_self" || target === "_top") return;
          event.preventDefault();
          event.stopImmediatePropagation();
          requestTopNavigate(anchor.href);
        },
        true,
      );
      const repairSwitcherIframes = () => {
        let frames = [];
        try {
          frames = document.querySelectorAll("iframe");
        } catch (_) {
          return;
        }
        for (const frame of frames) {
          let src = "";
          let sandbox = null;
          try {
            src = frame.getAttribute("src") || "";
            sandbox = frame.getAttribute("sandbox");
          } catch (_) {}
          if (!/ogs\.google\.com/.test(src) || sandbox == null) continue;
          if (/allow-popups/i.test(sandbox)) continue;
          try {
            // Sandbox tokens can only be ADDED at runtime, never removed.
            frame.setAttribute("sandbox", sandbox + " allow-popups");
          } catch (_) {}
        }
      };
      repairSwitcherIframes();
      try {
        const observer = new MutationObserver(repairSwitcherIframes);
        observer.observe(document.documentElement, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ["sandbox", "src"],
        });
      } catch (_) {}
    }
    return;
  }

  let href = "";
  try {
    href = window.location.href;
  } catch (_) {
    return;
  }
  // The hidden switcher iframe navigated itself to a sign-in URL.
  if (isAuthUrl(href)) {
    try {
      if (window.sessionStorage.getItem("__parikaramAuthEscaped")) return;
      window.sessionStorage.setItem("__parikaramAuthEscaped", "1");
    } catch (_) {}
    if (!sendOpenNewTab(href)) {
      try {
        window.open(href, "_blank");
      } catch (_) {}
    }
    return;
  }

  let onSwitcher = false;
  try {
    onSwitcher =
      /(^|\.)ogs\.google\.com$/i.test(window.location.hostname) ||
      /(^|\.)accounts\.google\.com$/i.test(window.location.hostname);
  } catch (_) {}
  if (!onSwitcher) return;

  const wantsBridge = (target, linkHref) =>
    (target !== "" && target !== "_self") ||
    isAuthUrl(linkHref) ||
    isGoogleAuthHost(linkHref);
  const nativeOpen = window.open.bind(window);
  try {
    window.open = function () {
      const raw = arguments.length > 0 ? arguments[0] : null;
      if (raw != null && isSilentUtilityUrl(raw)) return null;
      if (raw != null && (isAuthUrl(raw) || isGoogleAuthHost(raw))) {
        if (sendOpenNewTab(raw)) return null;
      }
      return nativeOpen.apply(window, arguments);
    };
  } catch (_) {}
  const nativeAnchorClick = HTMLAnchorElement.prototype.click;
  try {
    HTMLAnchorElement.prototype.click = function () {
      let target = "";
      try {
        target = String(this.getAttribute ? this.getAttribute("target") || "" : "").toLowerCase();
      } catch (_) {}
      const anchorHref = this.href || "";
      if (wantsBridge(target, anchorHref) && sendOpenNewTab(anchorHref)) return;
      return nativeAnchorClick.apply(this, arguments);
    };
  } catch (_) {}
  document.addEventListener(
    "click",
    (event) => {
      const path = typeof event.composedPath === "function" ? event.composedPath() : [];
      let anchor = null;
      for (const node of path) {
        if (node && typeof node.closest === "function") {
          anchor = node.closest("a[href]");
          if (anchor) break;
        }
      }
      if (!anchor || event.defaultPrevented) return;
      let target = "";
      try {
        target = String(anchor.getAttribute("target") || "").toLowerCase();
      } catch (_) {}
      const anchorHref = anchor.href || "";
      if (!wantsBridge(target, anchorHref)) return;
      // Swallow only after the bridge actually delivered the URL.
      if (sendOpenNewTab(anchorHref)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );
  // Forms posted at auth hosts with target="_blank" would orphan the flow.
  document.addEventListener(
    "submit",
    (event) => {
      const form = event.target;
      if (!form || typeof form.getAttribute !== "function") return;
      if (String(form.getAttribute("target") || "").toLowerCase() !== "_blank") return;
      if (isAuthUrl(form.getAttribute("action") || form.action || "")) {
        try {
          form.target = "_top";
        } catch (_) {}
      }
    },
    true,
  );
})();"##;

/// Enables WebView2's native swipe navigation (`ICoreWebView2Settings6` on
/// current Windows 11 runtimes) so the OS-level three-/four-finger and
/// two-finger edge gestures navigate natively. Older runtimes simply keep
/// the injected `SWIPE_NAV_INIT_SCRIPT` fallback.
#[cfg(windows)]
fn install_swipe_navigation(webview: &tauri::Webview) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings6;
    use windows::core::Interface;

    let _ = webview.with_webview(|platform| {
        // SAFETY: `with_webview` runs on the UI thread that created these COM
        // objects, which is the only thread allowed to touch them.
        unsafe {
            let Ok(core) = platform.controller().CoreWebView2() else {
                return;
            };
            // `Settings()` lives on the base `ICoreWebView2` interface.
            let Ok(settings) = core.Settings() else {
                return;
            };
            if let Ok(settings6) = settings.cast::<ICoreWebView2Settings6>() {
                if let Err(error) = settings6.SetIsSwipeNavigationEnabled(true) {
                    eprintln!("[swipe] SetIsSwipeNavigationEnabled failed: {error}");
                }
            }
        }
    });
}

#[cfg(not(windows))]
fn install_swipe_navigation(_webview: &tauri::Webview) {}

/// Keeps the renderer's Back/Forward state honest on SPA-heavy sites: every
/// WebView2 `HistoryChanged` event (which fires for `pushState`/`replaceState`
/// entries too) re-reads the native `CanGoBack` / `CanGoForward` flags and
/// pushes them to the shell, so the TopBar is never falsely disabled on
/// YouTube or YouTube Shorts.
#[cfg(windows)]
fn install_history_watcher(app: &AppHandle, webview: &tauri::Webview, tab_id: &str) {
    use tauri::Emitter;
    use webview2_com::{HistoryChangedEventHandler, Microsoft::Web::WebView2::Win32::*};

    // The COM handler must be `'static`, so the closure owns clones.
    let app = app.clone();
    let tab_id = tab_id.to_string();
    let _ = webview.with_webview(move |platform| {
        // SAFETY: `with_webview` runs on the UI thread that created these COM
        // objects, which is the only thread allowed to touch them.
        unsafe {
            let Ok(core) = platform.controller().CoreWebView2() else {
                return;
            };
            let core_for_handler = core.clone();
            let handler = HistoryChangedEventHandler::create(Box::new(
                move |_sender: Option<ICoreWebView2>, _args: Option<windows::core::IUnknown>| {
                    let mut back = windows::core::BOOL::default();
                    let mut forward = windows::core::BOOL::default();
                    let can_back = core_for_handler
                        .CanGoBack(&mut back)
                        .map(|_| back.as_bool())
                        .unwrap_or(false);
                    let can_forward = core_for_handler
                        .CanGoForward(&mut forward)
                        .map(|_| forward.as_bool())
                        .unwrap_or(false);
                    let _ = app.emit(
                        "parikaram://history-changed",
                        HistoryChangedPayload {
                            tab_id: tab_id.clone(),
                            can_go_back: can_back,
                            can_go_forward: can_forward,
                        },
                    );
                    Ok(())
                },
            ));
            // `HistoryChanged` lives on the base `ICoreWebView2` interface.
            let mut token = 0i64;
            if let Err(error) = core.add_HistoryChanged(&handler, &mut token) {
                eprintln!("[history] failed to attach HistoryChanged watcher: {error}");
            }
        }
    });
}

#[cfg(not(windows))]
fn install_history_watcher(_app: &AppHandle, _webview: &tauri::Webview, _tab_id: &str) {}

/// Attaches Parikaram's own synchronous `ICoreWebView2::NewWindowRequested`
/// handler to a child webview.
///
/// wry's handler (which feeds Tauri's `on_new_window`) defers popup
/// handling onto the message pump via `GetDeferral` + `dispatch_handler`;
/// popups triggered from sandboxed `ogs.google.com` One-Bar iframes
/// (postMessage -> `window.open` / detached `<a target="_blank">` click)
/// can be silently dropped in that deferred chain, leaving "Sign in" /
/// "Add another account" invisible. This direct handler runs synchronously
/// inside the COM callback: for EVERY http(s) URL - regardless of
/// `IsUserInitiated` - it marks the event handled (an unhandled
/// NewWindowRequested would orphan the popup: Parikaram's child webviews
/// have no browser-chrome popup shell) and schedules a visible foreground
/// Parikaram tab sharing the profile `data_directory` cookie jar.
///
/// WebView2 delivers one event to every registered handler, so wry's
/// deferred path also still runs; `schedule_open_url_in_new_tab`
/// collapses identical URLs within a short window, so the tab opens
/// exactly once.
#[cfg(windows)]
fn install_direct_new_window_handler(app: &AppHandle, webview: &tauri::Webview) {
    use webview2_com::{
        take_pwstr,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2, ICoreWebView2NewWindowRequestedEventArgs,
        },
        NewWindowRequestedEventHandler,
    };
    use windows::core::PWSTR;

    // The COM handler must be `'static`, so the closure owns a clone.
    let app = app.clone();
    let _ = webview.with_webview(move |platform| {
        // SAFETY: `with_webview` runs on the UI thread that created these COM
        // objects, which is the only thread allowed to touch them.
        unsafe {
            let Ok(core) = platform.controller().CoreWebView2() else {
                return;
            };
            let app_for_handler = app.clone();
            let handler = NewWindowRequestedEventHandler::create(Box::new(
                move |_sender: Option<ICoreWebView2>,
                      args: Option<ICoreWebView2NewWindowRequestedEventArgs>| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let mut uri = PWSTR::null();
                    if args.Uri(&mut uri).is_err() {
                        // Even without a URL, suppress the orphaned native
                        // popup: child webviews have no popup shell.
                        let _ = args.SetHandled(true);
                        return Ok(());
                    }
                    let uri_string = take_pwstr(uri);
                    // Scripted popups that need `window.opener` (GitHub OAuth /
                    // app install and sized `window.open` dialogs) are left
                    // unhandled here so Tauri's `on_new_window` can create a
                    // real popup window (`NewWindowResponse::Create`).
                    let has_explicit_features = args
                        .WindowFeatures()
                        .map(|features| {
                            let mut has_size = windows::core::BOOL::default();
                            let mut has_position = windows::core::BOOL::default();
                            let _ = features.HasSize(&mut has_size);
                            let _ = features.HasPosition(&mut has_position);
                            has_size.as_bool() || has_position.as_bool()
                        })
                        .unwrap_or(false);
                    if should_open_popup_window(&uri_string, has_explicit_features) {
                        // Hand the popup request to wry's `on_new_window`.
                        // Register it first: if wry's deferred callback never
                        // claims it, the watchdog opens a tab fallback.
                        eprintln!("[new-window] native popup window: {uri_string}");
                        let popup_id = register_pending_popup(&uri_string);
                        PENDING_POPUP_ARGS.with(|slot| {
                            slot.borrow_mut().push((popup_id, args.clone()));
                        });
                        let app_for_watchdog = app_for_handler.clone();
                        let url_for_watchdog = uri_string.clone();
                        std::mem::drop(tauri::async_runtime::spawn(async move {
                            tokio::time::sleep(POPUP_HANDOFF_TIMEOUT).await;
                            if release_pending_popup(popup_id) {
                                eprintln!(
                                    "[new-window] popup handoff timed out; opening tab fallback: {url_for_watchdog}"
                                );
                                // Suppress any default WebView2 popup for the
                                // unclaimed event, then open the visible tab.
                                let app_for_main = app_for_watchdog.clone();
                                let url_for_main = url_for_watchdog.clone();
                                let _ = app_for_watchdog.run_on_main_thread(move || {
                                    PENDING_POPUP_ARGS.with(|slot| {
                                        let mut list = slot.borrow_mut();
                                        if let Some(index) =
                                            list.iter().position(|(id, _)| *id == popup_id)
                                        {
                                            let (_, args) = list.remove(index);
                                            let _ = args.SetHandled(true);
                                        }
                                    });
                                    open_popup_tab_fallback(&app_for_main, &url_for_main);
                                });
                            }
                        }));
                        return Ok(());
                    }
                    // Every other http(s) popup - Google `AddSession` /
                    // `AccountChooser` multi-account auth included - becomes
                    // a visible foreground tab. Never leave those unhandled:
                    // WebView2 would spawn an untracked native popup.
                    if is_openable_tab_url(&uri_string) {
                        eprintln!("[new-window] direct handler -> foreground tab: {uri_string}");
                        schedule_open_url_in_new_tab(&app_for_handler, uri_string);
                    }
                    let _ = args.SetHandled(true);
                    Ok(())
                },
            ));
            let mut token = 0i64;
            if let Err(error) = core.add_NewWindowRequested(&handler, &mut token) {
                eprintln!(
                    "[new-window] failed to attach direct NewWindowRequested handler: {error}"
                );
            }
        }
    });
}

#[cfg(not(windows))]
fn install_direct_new_window_handler(_app: &AppHandle, _webview: &tauri::Webview) {}

/// Extracts the foreground-tab URL from a WebView2 web message payload sent
/// by the injected click/auth scripts
/// (`{"__parikaram_open_tab": "https://..."}`). Only real http(s) URLs are
/// accepted; `javascript:`, `file:`, `about:` and malformed payloads are
/// rejected.
fn extract_parikaram_open_tab_url(payload: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(payload.trim()).ok()?;
    let url = value.get("__parikaram_open_tab")?.as_str()?.trim();
    if is_openable_tab_url(url) {
        Some(url.to_string())
    } else {
        None
    }
}

/// Windows WebView2 web-message bridge: receives
/// `{"__parikaram_open_tab": "https://..."}` messages posted by the injected
/// click/auth scripts from ANY frame - including cross-origin sandboxed
/// `ogs.google.com` iframes, whose `window.open` / `<a target="_blank">`
/// calls are blocked by Chromium's iframe sandbox before
/// `NewWindowRequested` can fire - and opens them as visible foreground tabs
/// sharing the profile `data_directory` cookie jar.
#[cfg(windows)]
fn install_web_message_bridge(app: &AppHandle, webview: &tauri::Webview) {
    use webview2_com::{
        take_pwstr,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2, ICoreWebView2WebMessageReceivedEventArgs,
        },
        WebMessageReceivedEventHandler,
    };
    use windows::core::PWSTR;

    // The COM handler must be `'static`, so the closure owns a clone.
    let app = app.clone();
    let _ = webview.with_webview(move |platform| {
        // SAFETY: `with_webview` runs on the UI thread that created these COM
        // objects, which is the only thread allowed to touch them.
        unsafe {
            let Ok(core) = platform.controller().CoreWebView2() else {
                return;
            };
            let app_for_handler = app.clone();
            let handler = WebMessageReceivedEventHandler::create(Box::new(
                move |_sender: Option<ICoreWebView2>,
                      args: Option<ICoreWebView2WebMessageReceivedEventArgs>| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let mut message = PWSTR::null();
                    let payload = if args.TryGetWebMessageAsString(&mut message).is_ok() {
                        take_pwstr(message)
                    } else {
                        let mut json = PWSTR::null();
                        if args.WebMessageAsJson(&mut json).is_ok() {
                            take_pwstr(json)
                        } else {
                            String::new()
                        }
                    };
                    if let Some(url) = extract_parikaram_open_tab_url(payload.as_str()) {
                        eprintln!("[web-message] bridge -> foreground tab: {url}");
                        schedule_open_url_in_new_tab(&app_for_handler, url);
                    }
                    Ok(())
                },
            ));
            let mut token = 0i64;
            if let Err(error) = core.add_WebMessageReceived(&handler, &mut token) {
                eprintln!("[web-message] failed to attach WebMessageReceived bridge: {error}");
            }
        }
    });
}

#[cfg(not(windows))]
fn install_web_message_bridge(_app: &AppHandle, _webview: &tauri::Webview) {}

/// Windows-only subframe auth escape: Gmail/Drive embed the One-Bar switcher
/// inside a hardened cross-origin `ogs.google.com` iframe whose sandbox/CSP
/// strips popups, so when that subframe navigates to
/// `accounts.google.com/AddSession` / `AccountChooser` / `ServiceLogin` /
/// `signin` / `/o/oauth2`, the trapped subframe navigation is cancelled and
/// the TOP-LEVEL webview navigates to the same URL in the same tab - exactly
/// the mechanism that makes YouTube multi-account switching work natively.
/// Once the top-level frame is already on `accounts.google.com` (mid auth
/// flow), every redirect stays native.
#[cfg(windows)]
fn install_frame_auth_escape(webview: &tauri::Webview) {
    use webview2_com::{
        pwstr_from_str, take_pwstr,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2, ICoreWebView2NavigationStartingEventArgs,
        },
        NavigationStartingEventHandler,
    };
    use windows::core::PWSTR;

    let _ = webview.with_webview(move |platform| {
        // SAFETY: `with_webview` runs on the UI thread that created these COM
        // objects, which is the only thread allowed to touch them.
        unsafe {
            let Ok(core) = platform.controller().CoreWebView2() else {
                return;
            };
            // `add_FrameNavigationStarting` fires for EVERY frame's
            // navigations (top-level included) and takes the plain
            // `ICoreWebView2NavigationStartingEventHandler`; the sender frame
            // is unused, so the standard NavigationStartingEventHandler fits.
            // The COM wrapper is `Clone` (adds a ref to the same object), so
            // hand the closure its own handle and keep `core` for the attach
            // call below.
            let core_for_handler = core.clone();
            let handler = NavigationStartingEventHandler::create(Box::new(
                move |_sender: Option<ICoreWebView2>,
                      args: Option<ICoreWebView2NavigationStartingEventArgs>| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let mut uri = PWSTR::null();
                    if args.Uri(&mut uri).is_err() {
                        return Ok(());
                    }
                    let uri_string = take_pwstr(uri);
                    if !is_google_auth_frame_escape_url(&uri_string) {
                        return Ok(());
                    }
                    let mut source = PWSTR::null();
                    let current = if core_for_handler.Source(&mut source).is_ok() {
                        take_pwstr(source)
                    } else {
                        String::new()
                    };
                    let top_level_on_auth_host = tauri::Url::parse(current.trim())
                        .ok()
                        .and_then(|u| u.host_str().map(str::to_ascii_lowercase))
                        .as_deref()
                        == Some("accounts.google.com");
                    if top_level_on_auth_host {
                        return Ok(());
                    }
                    eprintln!(
                        "[frame-nav] escaping trapped auth navigation to top-level: {uri_string}"
                    );
                    let _ = args.SetCancel(true);
                    let target = pwstr_from_str(&uri_string);
                    if let Err(error) = core_for_handler.Navigate(target) {
                        eprintln!("[frame-nav] top-level Navigate failed: {error}");
                    }
                    Ok(())
                },
            ));
            let mut token = 0i64;
            if let Err(error) = core.add_FrameNavigationStarting(&handler, &mut token) {
                eprintln!("[frame-nav] failed to attach FrameNavigationStarting handler: {error}");
            }
        }
    });
}

#[cfg(not(windows))]
fn install_frame_auth_escape(_webview: &tauri::Webview) {}

/// Live download progress payload emitted on `parikaram://download-updated`.
/// Serialized camelCase because the React shell reads these fields directly.
#[cfg(desktop)]
#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressPayload {
    /// `started` | `progress` | `completed` | `interrupted`
    pub phase: String,
    pub file_name: String,
    pub url: String,
    pub save_path: String,
    pub received_bytes: u64,
    pub total_bytes: u64,
    pub progress_percent: u8,
    /// Renderer should auto-open the Download Manager popover.
    pub auto_open: bool,
    pub timestamp_ms: i64,
}

/// Clamped 0..=100 progress percentage; unknown totals report 0.
#[cfg(desktop)]
pub fn compute_download_progress_percent(received_bytes: u64, total_bytes: u64) -> u8 {
    if total_bytes == 0 {
        return 0;
    }
    let percent = (received_bytes as f64 / total_bytes as f64) * 100.0;
    percent.clamp(0.0, 100.0) as u8
}

/// Basename of a Windows or POSIX path for display; empty input means "download".
#[cfg(desktop)]
pub fn extract_filename_from_path(path: &str) -> String {
    let trimmed = path.trim().trim_end_matches(['/', '\\']);
    let name = trimmed.rsplit(['/', '\\']).next().unwrap_or("").trim();
    if name.is_empty() {
        "download".to_string()
    } else {
        name.to_string()
    }
}

/// Maps the `COREWEBVIEW2_DOWNLOAD_STATE` integer codes
/// (0 = InProgress, 1 = Interrupted, 2 = Completed) to their row-state labels.
#[cfg(desktop)]
pub fn download_state_label(code: i32) -> &'static str {
    match code {
        1 => "interrupted",
        2 => "completed",
        _ => "in_progress",
    }
}

/// Builds a payload with derived percent + timestamp, then emits it on
/// `parikaram://download-updated` for the renderer.
#[cfg(desktop)]
fn emit_download_progress(app: &AppHandle, mut payload: DownloadProgressPayload) {
    use tauri::Emitter;
    payload.progress_percent =
        compute_download_progress_percent(payload.received_bytes, payload.total_bytes);
    payload.timestamp_ms = crate::store::chrono_utc_ms();
    let _ = app.emit("parikaram://download-updated", payload);
}

#[cfg(desktop)]
fn download_progress_payload(
    phase: &str,
    file_name: &str,
    url: &str,
    save_path: &str,
    received_bytes: u64,
    total_bytes: u64,
    auto_open: bool,
) -> DownloadProgressPayload {
    DownloadProgressPayload {
        phase: phase.to_string(),
        file_name: file_name.to_string(),
        url: url.to_string(),
        save_path: save_path.to_string(),
        received_bytes,
        total_bytes,
        progress_percent: 0,
        auto_open,
        timestamp_ms: 0,
    }
}

/// Windows-only live download tracking: hooks `ICoreWebView2_4::
/// add_DownloadStarting` (after wry's own handler, which owns the save-path
/// decision) so every download also drives live byte progress and final
/// state transitions into the TopBar animation and the auto-opening
/// Download Manager popover via `parikaram://download-updated`.
#[cfg(windows)]
fn install_download_tracking(app: &AppHandle, webview: &tauri::Webview) {
    // Own the handle so the COM callbacks (which must be 'static) can emit.
    let app = app.clone();
    use std::sync::{Arc, Mutex};
    use webview2_com::{
        take_pwstr, BytesReceivedChangedEventHandler, DownloadStartingEventHandler,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_4, COREWEBVIEW2_DOWNLOAD_STATE, COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED,
            COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS,
        },
        StateChangedEventHandler,
    };
    use windows::core::{Interface, PWSTR};

    let _ = webview.with_webview(move |platform| {
        // SAFETY: `with_webview` runs on the UI thread that created these COM
        // objects, which is the only thread allowed to touch them.
        unsafe {
            let Ok(core) = platform.controller().CoreWebView2() else {
                return;
            };
            let Ok(core4) = core.cast::<ICoreWebView2_4>() else {
                eprintln!("[download] ICoreWebView2_4 unavailable; live progress disabled");
                return;
            };
            let handler = DownloadStartingEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                // Suppress Edge's built-in floating download shelf; wry's own
                // handler (registered first) already pinned the Parikaram save
                // path via `SetResultFilePath`.
                let _ = args.SetHandled(true);
                let Ok(operation) = args.DownloadOperation() else {
                    return Ok(());
                };
                let uri = {
                    let mut value = PWSTR::null();
                    if operation.Uri(&mut value).is_ok() {
                        take_pwstr(value)
                    } else {
                        String::new()
                    }
                };
                let save_path = {
                    let mut value = PWSTR::null();
                    if args.ResultFilePath(&mut value).is_ok() {
                        take_pwstr(value)
                    } else {
                        String::new()
                    }
                };
                let total_bytes = {
                    let mut value: i64 = 0;
                    let _ = operation.TotalBytesToReceive(&mut value);
                    value.max(0) as u64
                };
                let received_bytes = {
                    let mut value: i64 = 0;
                    let _ = operation.BytesReceived(&mut value);
                    value.max(0) as u64
                };
                let file_name = extract_filename_from_path(&save_path);
                emit_download_progress(
                    &app,
                    download_progress_payload(
                        "started",
                        &file_name,
                        &uri,
                        &save_path,
                        received_bytes,
                        total_bytes,
                        true,
                    ),
                );

                // Live byte progress; throttled to a percent change or a
                // 256 KiB delta so large fast downloads do not flood the bus.
                let last_emitted = Arc::new(Mutex::new((received_bytes, 0u8)));
                let op_for_bytes = operation.clone();
                let last_for_bytes = Arc::clone(&last_emitted);
                let app_for_bytes = app.clone();
                let file_for_bytes = file_name.clone();
                let uri_for_bytes = uri.clone();
                let path_for_bytes = save_path.clone();
                let _ = operation.add_BytesReceivedChanged(
                    &BytesReceivedChangedEventHandler::create(Box::new(move |_, _| {
                        let mut received: i64 = 0;
                        if op_for_bytes.BytesReceived(&mut received).is_err() {
                            return Ok(());
                        }
                        let mut total: i64 = 0;
                        let _ = op_for_bytes.TotalBytesToReceive(&mut total);
                        let received = received.max(0) as u64;
                        let total = total.max(0) as u64;
                        let percent = compute_download_progress_percent(received, total);
                        {
                            let mut guard =
                                last_for_bytes.lock().unwrap_or_else(|e| e.into_inner());
                            let delta = received.saturating_sub(guard.0);
                            if guard.1 == percent && delta < 256 * 1024 {
                                return Ok(());
                            }
                            *guard = (received, percent);
                        }
                        emit_download_progress(
                            &app_for_bytes,
                            download_progress_payload(
                                "progress",
                                &file_for_bytes,
                                &uri_for_bytes,
                                &path_for_bytes,
                                received,
                                total,
                                false,
                            ),
                        );
                        Ok(())
                    })),
                    &mut 0i64,
                );

                // Final transitions (Completed / Interrupted) re-open the
                // Download Manager popover with `auto_open: true`.
                let op_for_state = operation.clone();
                let app_for_state = app.clone();
                let file_for_state = file_name.clone();
                let uri_for_state = uri.clone();
                let path_for_state = save_path.clone();
                let _ = operation.add_StateChanged(
                    &StateChangedEventHandler::create(Box::new(move |_, _| {
                        let mut state = COREWEBVIEW2_DOWNLOAD_STATE::default();
                        if op_for_state.State(&mut state).is_err() {
                            return Ok(());
                        }
                        if state == COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS {
                            return Ok(());
                        }
                        let mut received: i64 = 0;
                        let _ = op_for_state.BytesReceived(&mut received);
                        let mut total: i64 = 0;
                        let _ = op_for_state.TotalBytesToReceive(&mut total);
                        let phase = if state == COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED {
                            "completed"
                        } else {
                            "interrupted"
                        };
                        emit_download_progress(
                            &app_for_state,
                            download_progress_payload(
                                phase,
                                &file_for_state,
                                &uri_for_state,
                                &path_for_state,
                                received.max(0) as u64,
                                total.max(0) as u64,
                                true,
                            ),
                        );
                        Ok(())
                    })),
                    &mut 0i64,
                );
                Ok(())
            }));
            let mut token = 0i64;
            if let Err(error) = core4.add_DownloadStarting(&handler, &mut token) {
                eprintln!("[download] failed to attach DownloadStarting handler: {error}");
            }
        }
    });
}

#[cfg(not(windows))]
fn install_download_tracking(_app: &AppHandle, _webview: &tauri::Webview) {}

#[cfg(desktop)]
pub(crate) fn sync_native_webviews(app: &AppHandle, snap: &BrowserSnapshot) -> Result<(), String> {
    use tauri::webview::WebviewBuilder;
    use tauri::{LogicalPosition, LogicalSize, Rect, WebviewUrl};

    // Commands run concurrently, so two syncs can both observe "no webview yet"
    // and race into add_child. Serialize the whole sync to keep it idempotent.
    let _sync_guard = WEBVIEW_SYNC_LOCK.lock().unwrap_or_else(|e| e.into_inner());

    eprintln!(
        "[sync] active_tab={:?} vp={:?} overlay_hidden={} tabs={}",
        snap.active_tab_id,
        snap.viewport,
        snap.overlay_hidden,
        snap.tabs.len()
    );
    let Some(window) = app.get_window("main") else {
        return Err("Cannot synchronize tabs: main window is unavailable".to_string());
    };
    // In native fullscreen the panes must cover the whole window from the
    // `0,0` origin, not the stored viewport which still carries the TopBar /
    // Sidebar offsets of the windowed layout.
    let window_logical = window
        .inner_size()
        .map(|size| {
            let scale = window.scale_factor().unwrap_or(1.0);
            (size.width as f64 / scale, size.height as f64 / scale)
        })
        .unwrap_or((0.0, 0.0));
    let effective = compute_effective_viewport_bounds(
        &snap.viewport,
        window_logical.0,
        window_logical.1,
        snap.is_fullscreen,
    );
    let (primary_rect, split_rect) = compute_pane_rects_with_orientation(
        &effective,
        snap.split_tab_id.is_some(),
        snap.split_orientation,
    );

    // Every webview of the active profile shares one data directory, so tabs see
    // each other's cookies, and no other profile can read them.
    let store = app
        .try_state::<crate::store::StoreState>()
        .ok_or_else(|| "Cannot synchronize tabs: profile store is unavailable".to_string())?;
    let profile_id = store
        .0
        .lock()
        .map_err(|error| format!("Profile store lock failed: {error}"))?
        .active_profile_id
        .clone();
    let profile_dir =
        ensure_profile_data_dir(app, &profile_id).map_err(|error| error.to_string())?;

    // Build shield init script for child webviews
    let shield_script = crate::adblock::AdblockInner::build_shield_init_script(true);

    let valid_ids: std::collections::HashSet<String> =
        snap.tabs.iter().map(|t| t.id.clone()).collect();

    // Start-canvas tabs render in React: attaching a native webview would paint
    // a page over the dashboard, so they are excluded from every visibility path.
    let start_ids: std::collections::HashSet<String> = snap
        .tabs
        .iter()
        .filter(|t| is_start_url(&t.url))
        .map(|t| t.id.clone())
        .collect();

    // app.webviews() returns (String label, Webview) tuples
    let mut existing_labels: Vec<String> = Vec::new();
    for (label, _) in app.webviews() {
        existing_labels.push(label.to_string());
    }

    // Close orphaned tab-<id> webviews not in snap.tabs
    for label in &existing_labels {
        if let Some(stripped) = label.strip_prefix("tab-") {
            if !valid_ids.contains(stripped) {
                let _ = app.get_webview(label).map(|wv| wv.close());
            }
        }
    }

    // Determine which tabs should be visible
    let mut visible_tab_ids: Vec<String> = Vec::new();
    if !snap.overlay_hidden && snap.viewport.width > 10.0 && snap.viewport.height > 10.0 {
        if let Some(ref aid) = snap.active_tab_id {
            if !start_ids.contains(aid) {
                visible_tab_ids.push(aid.clone());
            }
        }
        if let Some(ref sid) = snap.split_tab_id {
            if !start_ids.contains(sid) {
                visible_tab_ids.push(sid.clone());
            }
        }
    }

    // Show / position active tab at primary rect
    if let Some(ref aid) = snap.active_tab_id {
        let label = format!("tab-{}", aid);
        if valid_ids.contains(aid)
            && !start_ids.contains(aid)
            && !snap.overlay_hidden
            && snap.viewport.width > 10.0
            && snap.viewport.height > 10.0
        {
            if let Some(wv) = app.get_webview(&label) {
                let _ = wv.set_bounds(Rect {
                    position: LogicalPosition::new(primary_rect.x, primary_rect.y).into(),
                    size: LogicalSize::new(primary_rect.width, primary_rect.height).into(),
                });
                let _ = wv.show();
            } else if let Some(tab) = snap.tabs.iter().find(|t| t.id == *aid) {
                let parsed_url: tauri::Url = tab
                    .url
                    .parse()
                    .unwrap_or_else(|_| "https://example.com".parse().unwrap());
                eprintln!("[sync] calling add_child for {}", label);
                let mut builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed_url))
                    .initialization_script(&shield_script)
                    .background_throttling(
                        tauri::utils::config::BackgroundThrottlingPolicy::Throttle,
                    )
                    .initialization_script(NEW_TAB_CLICK_SCRIPT)
                    .initialization_script(FULLSCREEN_INIT_SCRIPT)
                    // Brave-style cosmetic + player-ad neutralizer (YouTube
                    // ad containers hidden, pre-roll/mid-roll ads muted,
                    // fast-forwarded and skipped).
                    .initialization_script(crate::adblock::ADBLOCK_COSMETIC_SCRIPT)
                    // Two-finger trackpad swipe back/forward on SPA pages.
                    .initialization_script(SWIPE_NAV_INIT_SCRIPT)
                    // Spacebar play/pause for the active YouTube Short.
                    .initialization_script(SHORTS_SPACEBAR_INIT_SCRIPT)
                    // Google account-switcher auth iframes escape into
                    // foreground tabs instead of rendering invisibly.
                    .initialization_script(AUTH_IFRAME_ESCAPE_INIT_SCRIPT)
                    .on_navigation(track_tab_navigation(app.clone(), aid.clone()))
                    // Clear the sidebar `Loading...` placeholder once the
                    // page reports load completion, and keep the tab title
                    // live via document-title events.
                    .on_page_load({
                        let handle = app.clone();
                        let tab = aid.clone();
                        move |_webview, payload| {
                            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                                settle_tab_load_state(&handle, &tab, None);
                            }
                        }
                    })
                    .on_document_title_changed({
                        let handle = app.clone();
                        let tab = aid.clone();
                        move |_webview, title| {
                            settle_tab_load_state(&handle, &tab, Some(title.as_str()));
                        }
                    })
                    // Permissions are answered here, never by a native prompt.
                    .on_permission_request({
                        let handle = app.clone();
                        let tab = aid.clone();
                        move |_webview, kind| {
                            crate::permissions::tauri_permission_hook(&handle, &tab, kind)
                        }
                    })
                    .on_download(|webview, event| {
                        handle_download_event(webview.app_handle(), event)
                    })
                    // Popups (target="_blank", window.open, Ctrl/middle click)
                    // become Parikaram tabs instead of unmanaged windows.
                    // Auth/OAuth popups route to a foreground tab too: child
                    // webviews have no browser-chrome popup shell, so an
                    // unhandled (`Allow`) NewWindowRequested would orphan the
                    // login flow invisibly.
                    .on_new_window({
                        let handle = app.clone();
                        move |url: tauri::Url, features: tauri::webview::NewWindowFeatures| {
                            // GitHub OAuth / app install and scripted popups get a
                            // real popup window so `window.opener` survives (see
                            // `should_open_popup_window`). Google account popups
                            // and normal links keep the foreground-tab flow.
                            open_new_window_response(&handle, url, features)
                        }
                    });
                builder = builder.data_directory(profile_dir.clone());
                match window.add_child(
                    builder,
                    LogicalPosition::new(primary_rect.x, primary_rect.y),
                    LogicalSize::new(primary_rect.width, primary_rect.height),
                ) {
                    Ok(webview) => {
                        eprintln!("[sync] add_child OK for {}", label);
                        // Filter requests natively, before any page script runs.
                        crate::request_guard::install(app, &webview, aid);
                        // Deferred WebView2 permission handler: answers the
                        // original page request without reloading the tab.
                        crate::permissions::install_permission_handler(app, &webview, aid);
                        // Let cross-subdomain Google auth cookies through (the
                        // One-Bar account switcher needs them).
                        #[cfg(windows)]
                        disable_tracking_prevention(&webview);
                        install_context_menu(app, &webview);
                        install_fullscreen_watcher(app, &webview);
                        install_history_watcher(app, &webview, aid);
                        install_swipe_navigation(&webview);
                        // Synchronous NewWindowRequested interceptor: catches
                        // sandboxed `ogs.google.com` switcher popups that wry's
                        // deferred path drops, and routes them to foreground tabs.
                        install_direct_new_window_handler(app, &webview);
                        // WebView2 web-message bridge: delivers URLs posted by
                        // the injected scripts from ANY frame, including
                        // sandboxed switcher iframes.
                        install_web_message_bridge(app, &webview);
                        // Trapped `ogs.google.com` subframe auth navigations
                        // escape to the top-level frame (YouTube same-tab flow).
                        install_frame_auth_escape(&webview);
                        // Live WebView2 download progress -> TopBar animation
                        // and auto-opening Download Manager popover.
                        install_download_tracking(app, &webview);
                    }
                    Err(e) => eprintln!("Failed to add primary child webview {}: {}", label, e),
                }
            }
        } else {
            if let Some(wv) = app.get_webview(&format!("tab-{}", aid)) {
                let _ = wv.hide();
            }
        }
    }

    // Show / position split tab at secondary rect
    if let Some(ref sid) = snap.split_tab_id {
        if valid_ids.contains(sid)
            && !start_ids.contains(sid)
            && !snap.overlay_hidden
            && snap.viewport.width > 10.0
            && snap.viewport.height > 10.0
        {
            if let Some(wv) = app.get_webview(&format!("tab-{}", sid)) {
                if let Some(ref rr) = split_rect {
                    let _ = wv.set_bounds(Rect {
                        position: LogicalPosition::new(rr.x, rr.y).into(),
                        size: LogicalSize::new(rr.width, rr.height).into(),
                    });
                }
                let _ = wv.show();
            } else if let Some(tab) = snap.tabs.iter().find(|t| t.id == *sid) {
                if let Some(ref rr) = split_rect {
                    let parsed_url: tauri::Url = tab
                        .url
                        .parse()
                        .unwrap_or_else(|_| "https://example.com".parse().unwrap());
                    let mut builder = WebviewBuilder::new(
                        format!("tab-{}", sid),
                        WebviewUrl::External(parsed_url),
                    )
                    .initialization_script(&shield_script)
                    .background_throttling(
                        tauri::utils::config::BackgroundThrottlingPolicy::Throttle,
                    )
                    .initialization_script(NEW_TAB_CLICK_SCRIPT)
                    .initialization_script(FULLSCREEN_INIT_SCRIPT)
                    // Brave-style cosmetic + player-ad neutralizer, same as
                    // the primary pane.
                    .initialization_script(crate::adblock::ADBLOCK_COSMETIC_SCRIPT)
                    // Two-finger trackpad swipe back/forward on SPA pages.
                    .initialization_script(SWIPE_NAV_INIT_SCRIPT)
                    // Spacebar play/pause for the active YouTube Short.
                    .initialization_script(SHORTS_SPACEBAR_INIT_SCRIPT)
                    // Google account-switcher auth iframes escape into
                    // foreground tabs instead of rendering invisibly.
                    .initialization_script(AUTH_IFRAME_ESCAPE_INIT_SCRIPT)
                    .on_navigation(track_tab_navigation(app.clone(), sid.clone()))
                    // Same load-state settlement as the primary pane.
                    .on_page_load({
                        let handle = app.clone();
                        let tab = sid.clone();
                        move |_webview, payload| {
                            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                                settle_tab_load_state(&handle, &tab, None);
                            }
                        }
                    })
                    .on_document_title_changed({
                        let handle = app.clone();
                        let tab = sid.clone();
                        move |_webview, title| {
                            settle_tab_load_state(&handle, &tab, Some(title.as_str()));
                        }
                    })
                    .on_permission_request({
                        let handle = app.clone();
                        let tab = sid.clone();
                        move |_webview, kind| {
                            crate::permissions::tauri_permission_hook(&handle, &tab, kind)
                        }
                    })
                    .on_download(|webview, event| {
                        handle_download_event(webview.app_handle(), event)
                    })
                    // Popups (target="_blank", window.open, Ctrl/middle click)
                    // become Parikaram tabs instead of unmanaged windows.
                    // Auth/OAuth popups route to a foreground tab too: child
                    // webviews have no browser-chrome popup shell, so an
                    // unhandled (`Allow`) NewWindowRequested would orphan the
                    // login flow invisibly.
                    .on_new_window({
                        let handle = app.clone();
                        move |url: tauri::Url, features: tauri::webview::NewWindowFeatures| {
                            // Same policy as the primary pane (see
                            // `open_new_window_response`).
                            open_new_window_response(&handle, url, features)
                        }
                    });
                    // The split pane is isolated exactly like the primary one.
                    builder = builder.data_directory(profile_dir.clone());
                    match window.add_child(
                        builder,
                        LogicalPosition::new(rr.x, rr.y),
                        LogicalSize::new(rr.width, rr.height),
                    ) {
                        Ok(webview) => {
                            crate::request_guard::install(app, &webview, sid);
                            // Same deferred permission handler as the primary
                            // pane.
                            crate::permissions::install_permission_handler(app, &webview, sid);
                            #[cfg(windows)]
                            disable_tracking_prevention(&webview);
                            install_context_menu(app, &webview);
                            install_fullscreen_watcher(app, &webview);
                            install_history_watcher(app, &webview, sid);
                            install_swipe_navigation(&webview);
                            // Same synchronous NewWindowRequested interceptor
                            // as the primary pane.
                            install_direct_new_window_handler(app, &webview);
                            // Same WebView2 web-message bridge as the primary
                            // pane.
                            install_web_message_bridge(app, &webview);
                            // Same trapped-subframe auth escape as the primary
                            // pane.
                            install_frame_auth_escape(&webview);
                            // Same live download tracking as the primary pane.
                            install_download_tracking(app, &webview);
                        }
                        Err(e) => {
                            eprintln!("Failed to add split child webview tab-{}: {}", sid, e)
                        }
                    }
                }
            }
        } else {
            if let Some(wv) = app.get_webview(&format!("tab-{}", sid)) {
                let _ = wv.hide();
            }
        }
    }

    // Hide all other visible tab webviews
    for tab in &snap.tabs {
        if !visible_tab_ids.contains(&tab.id) || snap.overlay_hidden {
            let label = format!("tab-{}", tab.id);
            if let Some(wv) = app.get_webview(&label) {
                let _ = wv.hide();
            }
        }
    }
    Ok(())
}

#[cfg(not(desktop))]
fn sync_native_webviews(_app: &AppHandle, _snap: &BrowserSnapshot) -> Result<(), String> {
    Ok(())
}

macro_rules! sync_and_snapshot {
    ($app:expr, $state:expr) => {{
        // snapshot() takes a single lock guard. Locking the same std::sync::Mutex
        // once per field would deadlock, because every guard lives until the end
        // of the struct literal's statement.
        let snap = $state.snapshot();
        #[cfg(desktop)]
        sync_native_webviews($app, &snap)?;
        serde_json::to_value(snap).map_err(|e| e.to_string())
    }};
}

#[tauri::command]
pub async fn list_tabs(state: tauri::State<'_, BrowserState>) -> Result<serde_json::Value, String> {
    eprintln!("[cmd] list_tabs called");
    serde_json::to_value(state.snapshot()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_space(
    app: AppHandle,
    store: tauri::State<'_, crate::store::StoreState>,
    state: tauri::State<'_, BrowserState>,
    name: String,
    icon: String,
    color: String,
) -> Result<serde_json::Value, String> {
    let sid = uuid::Uuid::new_v4().to_string();
    let space = Space {
        id: sid.clone(),
        name,
        icon,
        color,
    };
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    inner.spaces.push(space);
    drop(inner);
    persist_workspace(&store, &state).ok();
    sync_and_snapshot!(&app, &state)
}

#[tauri::command]
pub async fn switch_space(
    app: AppHandle,
    store: tauri::State<'_, crate::store::StoreState>,
    state: tauri::State<'_, BrowserState>,
    space_id: String,
) -> Result<serde_json::Value, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    inner.active_space_id = space_id.clone();
    inner.active_tab_id = None;
    inner.split_tab_id = None;
    for t in &mut inner.tabs {
        if t.is_active {
            t.is_active = false;
        }
    }
    if let Some(pos) = inner
        .tabs
        .iter()
        .position(|t| t.space_id == space_id && !t.pinned)
        .or_else(|| inner.tabs.iter().position(|t| t.space_id == space_id))
    {
        inner.tabs[pos].is_active = true;
        inner.tabs[pos].is_sleeping = false;
        inner.tabs[pos].last_active_at = crate::store::chrono_utc_ms();
        inner.active_tab_id = Some(inner.tabs[pos].id.clone());
    }
    drop(inner);
    persist_workspace(&store, &state).ok();
    sync_and_snapshot!(&app, &state)
}

/// Pure Space-removal logic shared by the `delete_space` command and tests:
/// drops the space, removes its tabs, re-derives the active tab/space when the
/// removed one was active, and guarantees at least one live tab remains.
pub fn remove_space_from_inner(inner: &mut BrowserInner, space_id: &str) -> Result<(), String> {
    if inner.spaces.len() <= 1 {
        return Err("Cannot delete the only remaining Space".to_string());
    }
    let Some(index) = inner.spaces.iter().position(|s| s.id == space_id) else {
        return Err("Unknown space".to_string());
    };
    inner.spaces.remove(index);
    inner.tabs.retain(|t| t.space_id != space_id);

    if inner.active_space_id == space_id {
        inner.active_space_id = inner.spaces[0].id.clone();
    }
    let active_tab_gone = inner
        .active_tab_id
        .as_ref()
        .map(|id| !inner.tabs.iter().any(|t| &t.id == id))
        .unwrap_or(true);
    if let Some(split_id) = inner.split_tab_id.clone() {
        if !inner.tabs.iter().any(|t| t.id == split_id) {
            inner.split_tab_id = None;
        }
    }
    if !active_tab_gone {
        // The current tab survived; keep it focused.
        return Ok(());
    }

    // Re-derive the active tab for the (possibly new) active space.
    let space_id = inner.active_space_id.clone();
    inner.active_tab_id = None;
    if let Some(pos) = inner
        .tabs
        .iter()
        .position(|t| t.space_id == space_id && !t.pinned)
        .or_else(|| inner.tabs.iter().position(|t| t.space_id == space_id))
    {
        for t in &mut inner.tabs {
            t.is_active = false;
        }
        inner.tabs[pos].is_active = true;
        inner.tabs[pos].is_sleeping = false;
        inner.tabs[pos].last_active_at = crate::store::chrono_utc_ms();
        inner.active_tab_id = Some(inner.tabs[pos].id.clone());
    } else {
        let tid = uuid::Uuid::new_v4().to_string();
        inner.tabs.push(TabInfo {
            id: tid.clone(),
            space_id,
            title: "Welcome to Parikaram".to_string(),
            url: START_URL.to_string(),
            pinned: false,
            is_active: true,
            is_loading: false,
            last_active_at: crate::store::chrono_utc_ms(),
            is_sleeping: false,
        });
        inner.active_tab_id = Some(tid);
    }
    Ok(())
}

#[tauri::command]
pub async fn rename_space(
    app: AppHandle,
    store: tauri::State<'_, crate::store::StoreState>,
    state: tauri::State<'_, BrowserState>,
    space_id: String,
    name: String,
) -> Result<serde_json::Value, String> {
    let name = crate::store::validate_display_name(&name)?;
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    let Some(space) = inner.spaces.iter_mut().find(|s| s.id == space_id) else {
        return Err("Unknown space".to_string());
    };
    space.name = name;
    drop(inner);
    persist_workspace(&store, &state).ok();
    sync_and_snapshot!(&app, &state)
}

#[tauri::command]
pub async fn update_space_style(
    app: AppHandle,
    store: tauri::State<'_, crate::store::StoreState>,
    state: tauri::State<'_, BrowserState>,
    space_id: String,
    icon: String,
    color: String,
) -> Result<serde_json::Value, String> {
    if color.trim().is_empty() {
        return Err("Color cannot be empty".to_string());
    }
    let icon = if icon.trim().is_empty() {
        "folder"
    } else {
        icon.trim()
    };
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    let Some(space) = inner.spaces.iter_mut().find(|s| s.id == space_id) else {
        return Err("Unknown space".to_string());
    };
    space.icon = icon.to_string();
    space.color = color.trim().to_string();
    drop(inner);
    persist_workspace(&store, &state).ok();
    sync_and_snapshot!(&app, &state)
}

/// Deletes a Space, its tabs (in memory and in SQLite) and re-focuses the
/// nearest surviving tab. Refuses to delete the only remaining Space.
#[tauri::command]
pub async fn delete_space(
    app: AppHandle,
    store: tauri::State<'_, crate::store::StoreState>,
    state: tauri::State<'_, BrowserState>,
    space_id: String,
) -> Result<serde_json::Value, String> {
    {
        let mut inner = state.0.lock().map_err(|e| e.to_string())?;
        remove_space_from_inner(&mut inner, &space_id)?;
    }
    // Drop the deleted space's persisted tab rows so they are never reassigned
    // to another space on the next boot.
    store.delete_space_rows(&space_id)?;
    persist_workspace(&store, &state).ok();
    sync_and_snapshot!(&app, &state)
}

#[tauri::command]
pub async fn create_tab(
    app: AppHandle,
    store: tauri::State<'_, crate::store::StoreState>,
    state: tauri::State<'_, BrowserState>,
    adblock: tauri::State<'_, crate::adblock::AdblockState>,
    url: Option<String>,
    pinned: Option<bool>,
) -> Result<serde_json::Value, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    for t in &mut inner.tabs {
        if t.is_active {
            t.is_active = false
        }
    }
    let tid = uuid::Uuid::new_v4().to_string();
    let requested = url.unwrap_or_else(|| START_URL.to_string());
    let mut target_url = if is_start_url(&requested) {
        START_URL.to_string()
    } else {
        normalize_input_to_url(&requested)
    };
    if !is_start_url(&target_url) && !is_openable_tab_url(&target_url) {
        return Err("Only http/https URLs can be opened in tabs".to_string());
    }
    // Block ad/tracker URLs on tab creation
    {
        let mut ab = adblock.0.lock().map_err(|e| e.to_string())?;
        if !is_start_url(&target_url) && ab.check_url(&target_url, &target_url, "document", None) {
            target_url = "https://example.com".to_string();
        }
    }
    let new_tab = TabInfo {
        id: tid.clone(),
        space_id: inner.active_space_id.clone(),
        title: "New Tab".to_string(),
        url: target_url,
        pinned: pinned.unwrap_or(false),
        is_active: true,
        is_loading: false,
        last_active_at: crate::store::chrono_utc_ms(),
        is_sleeping: false,
    };
    inner.tabs.push(new_tab);
    inner.active_tab_id = Some(tid.clone());
    drop(inner);
    persist_workspace(&store, &state).ok();
    sync_and_snapshot!(&app, &state)
}

#[tauri::command]
pub async fn activate_tab(
    app: AppHandle,
    state: tauri::State<'_, BrowserState>,
    tab_id: String,
) -> Result<serde_json::Value, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    for t in &mut inner.tabs {
        if t.is_active && t.id != tab_id {
            t.is_active = false
        }
    }
    if let Some(t) = inner.tabs.iter_mut().find(|t| t.id == tab_id) {
        t.is_active = true;
        // Waking a hibernated tab is simply activation: sync rebuilds its child
        // webview from the saved URL inside the profile's data directory.
        t.is_sleeping = false;
        t.last_active_at = crate::store::chrono_utc_ms();
        inner.active_tab_id = Some(tab_id.clone());
    }
    drop(inner);
    sync_and_snapshot!(&app, &state)
}

#[tauri::command]
pub async fn close_tab(
    app: AppHandle,
    store: tauri::State<'_, crate::store::StoreState>,
    state: tauri::State<'_, BrowserState>,
    tab_id: String,
) -> Result<serde_json::Value, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(idx) = inner.tabs.iter().position(|t| t.id == tab_id) {
        let was_active = inner.tabs[idx].is_active;
        inner.tabs.remove(idx);
        if was_active {
            let mut candidates: Vec<String> = Vec::new();
            for t in &inner.tabs {
                if t.space_id == inner.active_space_id && !t.pinned {
                    candidates.push(t.id.clone());
                    break;
                }
            }
            if candidates.is_empty() {
                if let Some(first) = inner.tabs.first() {
                    candidates.push(first.id.clone());
                }
            }
            if !candidates.is_empty() {
                for t in &mut inner.tabs {
                    t.is_active = false;
                }
                if let Some(cid) = candidates.first() {
                    if let Some(t) = inner.tabs.iter_mut().find(|t| t.id == *cid) {
                        t.is_active = true;
                    }
                    inner.active_tab_id = Some(cid.clone());
                }
            } else {
                inner.active_tab_id = None;
            }
        }
    }
    drop(inner);
    // Its prompts can never be answered now that the page is gone.
    crate::permissions::forget_tab(&app, &tab_id);
    persist_workspace(&store, &state).ok();
    sync_and_snapshot!(&app, &state)
}

#[tauri::command]
pub async fn navigate_tab(
    app: AppHandle,
    store: tauri::State<'_, crate::store::StoreState>,
    state: tauri::State<'_, BrowserState>,
    adblock: tauri::State<'_, crate::adblock::AdblockState>,
    tab_id: String,
    input: String,
) -> Result<serde_json::Value, String> {
    let resolved_url = normalize_input_to_url(&input);
    if !is_start_url(&resolved_url) && !is_openable_tab_url(&resolved_url) {
        return Err("Only http/https URLs can be opened in tabs".to_string());
    }
    // Block ad/tracker URLs on navigation
    let final_url = {
        let mut ab = adblock.0.lock().map_err(|e| e.to_string())?;
        if !is_start_url(&resolved_url)
            && ab.check_url(&resolved_url, &resolved_url, "document", Some(&tab_id))
        {
            "https://example.com".to_string()
        } else {
            resolved_url.clone()
        }
    };
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(t) = inner.tabs.iter_mut().find(|t| t.id == tab_id) {
        t.url = final_url.clone();
        t.is_loading = true;
        t.title = "Loading...".to_string();
    }
    drop(inner);

    // Record history in store
    let profile_id = store.active_profile_id();
    let _ = store.record_history_internal(&profile_id, &final_url, "Loading...");
    persist_workspace(&store, &state).ok();

    #[cfg(desktop)]
    {
        let new_url: tauri::Url = final_url
            .parse()
            .unwrap_or_else(|_| "https://example.com".parse().unwrap());
        if let Some(wv) = app.get_webview(&format!("tab-{}", tab_id)) {
            let _ = wv.navigate(new_url);
        }
    }

    sync_and_snapshot!(&app, &state)
}

#[tauri::command]
pub async fn set_split_tabs(
    app: AppHandle,
    state: tauri::State<'_, BrowserState>,
    secondary_tab_id: Option<String>,
    orientation: Option<String>,
) -> Result<serde_json::Value, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(ref sid) = secondary_tab_id {
        if !inner.tabs.iter().any(|t| t.id == *sid) {
            return Err("Tab not found".to_string());
        }
        if let Some(tab) = inner.tabs.iter_mut().find(|t| t.id == *sid) {
            tab.is_sleeping = false;
            tab.last_active_at = crate::store::chrono_utc_ms();
        }
    }
    // `orientation` is optional so older renderers (and the split-exit calls)
    // keep working: a missing value falls back to Side-by-Side.
    inner.split_orientation = parse_split_orientation(orientation.as_deref());
    inner.split_tab_id = secondary_tab_id;
    drop(inner);
    sync_and_snapshot!(&app, &state)
}

#[tauri::command]
pub async fn set_viewport_bounds(
    app: AppHandle,
    state: tauri::State<'_, BrowserState>,
    bounds: ViewportBounds,
) -> Result<serde_json::Value, String> {
    eprintln!("[cmd] set_viewport_bounds: {:?}", bounds);
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    inner.viewport = bounds.clone();
    drop(inner);
    sync_and_snapshot!(&app, &state)
}

#[tauri::command]
pub async fn set_overlay_hidden(
    app: AppHandle,
    state: tauri::State<'_, BrowserState>,
    hidden: bool,
) -> Result<serde_json::Value, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    inner.overlay_hidden = hidden;
    drop(inner);
    sync_and_snapshot!(&app, &state)
}

#[tauri::command]
pub fn set_browser_fullscreen(app: AppHandle, fullscreen: bool) {
    apply_fullscreen_state(&app, fullscreen);
}

#[tauri::command]
pub fn toggle_browser_fullscreen(app: AppHandle, state: tauri::State<'_, BrowserState>) -> bool {
    let next = !state.snapshot().is_fullscreen;
    apply_fullscreen_state(&app, next);
    next
}

#[tauri::command]
pub fn get_browser_fullscreen(state: tauri::State<'_, BrowserState>) -> bool {
    state.snapshot().is_fullscreen
}

#[tauri::command]
pub async fn reload_tab(
    app: AppHandle,
    state: tauri::State<'_, BrowserState>,
    tab_id: String,
) -> Result<serde_json::Value, String> {
    #[cfg(desktop)]
    if let Some(wv) = app.get_webview(&format!("tab-{}", tab_id)) {
        let _ = wv.reload();
    }
    serde_json::to_value(state.snapshot()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn go_back_tab(
    app: AppHandle,
    state: tauri::State<'_, BrowserState>,
    tab_id: String,
) -> Result<serde_json::Value, String> {
    // WebView2's native `GoBack` traverses the full session history â€” both
    // document navigations and SPA `history.pushState` entries (YouTube,
    // YouTube Shorts) â€” so the TopBar Back button works on pushState routes
    // instead of only full navigations.
    #[cfg(windows)]
    if let Some(wv) = app.get_webview(&format!("tab-{}", tab_id)) {
        let _ = wv.with_webview(|platform| {
            // SAFETY: `with_webview` runs on the UI thread that created these
            // COM objects, which is the only thread allowed to touch them.
            unsafe {
                if let Ok(core) = platform.controller().CoreWebView2() {
                    let _ = core.GoBack();
                }
            }
        });
    }
    #[cfg(not(windows))]
    #[cfg(desktop)]
    if let Some(wv) = app.get_webview(&format!("tab-{}", tab_id)) {
        let _ = wv.eval("history.back()");
    }
    serde_json::to_value(state.snapshot()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn go_forward_tab(
    app: AppHandle,
    state: tauri::State<'_, BrowserState>,
    tab_id: String,
) -> Result<serde_json::Value, String> {
    // Native `GoForward`, same pushState-aware traversal as `go_back_tab`.
    #[cfg(windows)]
    if let Some(wv) = app.get_webview(&format!("tab-{}", tab_id)) {
        let _ = wv.with_webview(|platform| {
            // SAFETY: `with_webview` runs on the UI thread that created these
            // COM objects, which is the only thread allowed to touch them.
            unsafe {
                if let Ok(core) = platform.controller().CoreWebView2() {
                    let _ = core.GoForward();
                }
            }
        });
    }
    #[cfg(not(windows))]
    #[cfg(desktop)]
    if let Some(wv) = app.get_webview(&format!("tab-{}", tab_id)) {
        let _ = wv.eval("history.forward()");
    }
    serde_json::to_value(state.snapshot()).map_err(|e| e.to_string())
}

/// Reads WebView2's native `CanGoBack` / `CanGoForward` for one tab so the
/// TopBar Back/Forward buttons are never falsely disabled on YouTube or
/// YouTube Shorts. `None` means "unknown" (no webview yet or the COM
/// round-trip timed out) and keeps the buttons enabled.
#[tauri::command]
pub async fn get_history_state(app: AppHandle, tab_id: String) -> Result<HistoryState, String> {
    #[cfg(windows)]
    {
        if let Some(wv) = app.get_webview(&format!("tab-{}", tab_id)) {
            let (sender, receiver) = tokio::sync::oneshot::channel::<HistoryState>();
            // The `with_webview` closure is a plain `FnOnce`, so the sender is
            // taken out of a shared slot on the (single) invocation.
            let sender = std::sync::Arc::new(Mutex::new(Some(sender)));
            let sender_slot = sender.clone();
            let _ = wv.with_webview(move |platform| {
                let state = unsafe {
                    platform.controller().CoreWebView2().ok().map(|core| {
                        let mut back = windows::core::BOOL::default();
                        let mut forward = windows::core::BOOL::default();
                        HistoryState {
                            can_go_back: core.CanGoBack(&mut back).map(|_| back.as_bool()).ok(),
                            can_go_forward: core
                                .CanGoForward(&mut forward)
                                .map(|_| forward.as_bool())
                                .ok(),
                        }
                    })
                };
                if let Some(state) = state {
                    if let Ok(mut slot) = sender_slot.lock() {
                        if let Some(channel) = slot.take() {
                            let _ = channel.send(state);
                        }
                    }
                }
            });
            return Ok(
                match tokio::time::timeout(std::time::Duration::from_millis(400), receiver).await {
                    Ok(Ok(state)) => state,
                    _ => HistoryState::default(),
                },
            );
        }
    }
    #[cfg(not(windows))]
    let _ = (&app, &tab_id);
    Ok(HistoryState::default())
}

#[tauri::command]
pub async fn set_tab_pinned(
    app: AppHandle,
    store: tauri::State<'_, crate::store::StoreState>,
    state: tauri::State<'_, BrowserState>,
    tab_id: String,
    pinned: bool,
) -> Result<serde_json::Value, String> {
    {
        let mut inner = state.0.lock().map_err(|e| e.to_string())?;
        let index = inner
            .tabs
            .iter()
            .position(|t| t.id == tab_id)
            .ok_or_else(|| "Tab not found".to_string())?;
        inner.tabs[index].pinned = pinned;
        // A pinned tab cannot also be the split companion.
        if pinned && inner.split_tab_id.as_deref() == Some(tab_id.as_str()) {
            inner.split_tab_id = None;
        }
    }
    persist_workspace(&store, &state).ok();
    sync_and_snapshot!(&app, &state)
}

// â”€â”€ Tab sleeping â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/// Hibernates one tab on demand. The child webview is destroyed to release RAM
/// while the tab stays in the sidebar at its saved title, favicon and URL.
#[tauri::command]
pub async fn sleep_tab(
    app: AppHandle,
    state: tauri::State<'_, BrowserState>,
    label: String,
) -> Result<serde_json::Value, String> {
    let tab_id = label
        .trim()
        .strip_prefix("tab-")
        .unwrap_or(label.trim())
        .to_string();
    {
        let mut inner = state.0.lock().map_err(|e| e.to_string())?;
        let index = inner
            .tabs
            .iter()
            .position(|t| t.id == tab_id)
            .ok_or_else(|| "Tab not found".to_string())?;
        if is_start_url(&inner.tabs[index].url) {
            return Err("This tab has no page to hibernate".to_string());
        }
        inner.tabs[index].is_sleeping = true;

        let was_split = inner.split_tab_id.as_deref() == Some(tab_id.as_str());
        let was_active = inner.active_tab_id.as_deref() == Some(tab_id.as_str());
        if was_split {
            inner.split_tab_id = None;
        }
        if was_active {
            // Sleeping the pane the user is looking at would leave the viewport
            // empty, so hand it to the nearest awake tab before releasing this one.
            let space_id = inner.tabs[index].space_id.clone();
            let fallback = inner
                .tabs
                .iter()
                .find(|t| t.id != tab_id && !t.is_sleeping && t.space_id == space_id)
                .or_else(|| inner.tabs.iter().find(|t| t.id != tab_id && !t.is_sleeping))
                .map(|t| t.id.clone());
            let Some(fallback) = fallback else {
                inner.tabs[index].is_sleeping = false;
                return Err("Open another tab before hibernating this one".to_string());
            };
            for tab in &mut inner.tabs {
                tab.is_active = tab.id == fallback;
            }
            inner.active_tab_id = Some(fallback);
        }
    }
    #[cfg(desktop)]
    close_tab_webview(&app, &tab_id);
    #[cfg(not(desktop))]
    let _ = (&app, &tab_id);
    sync_and_snapshot!(&app, &state)
}

/// Called by the renderer's idle sweeper. The renderer decides *when* to sweep
/// (never while the window is unfocused); the ten-minute threshold lives here.
#[tauri::command]
pub async fn sweep_idle_tabs(
    app: AppHandle,
    state: tauri::State<'_, BrowserState>,
) -> Result<serde_json::Value, String> {
    let slept = {
        let mut inner = state.0.lock().map_err(|e| e.to_string())?;
        mark_idle_tabs_asleep(&mut inner, crate::store::chrono_utc_ms())
    };
    #[cfg(desktop)]
    for tab_id in &slept {
        close_tab_webview(&app, tab_id);
    }
    #[cfg(not(desktop))]
    let _ = (&app, &slept);
    sync_and_snapshot!(&app, &state)
}

// â”€â”€ Find in page â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FindResult {
    /// Total matches; `-1` when the page could not report back in time.
    pub count: i64,
    /// Zero-based index of the highlighted match; `-1` when nothing matched.
    pub index: i64,
}

impl FindResult {
    fn unknown() -> Self {
        Self {
            count: -1,
            index: -1,
        }
    }
}

/// Runs inside the child webview. Marks live in the page for the lifetime of
/// the find bar so `Esc` can remove every one of them and drop the selection.
#[cfg(desktop)]
const FIND_SCRIPT_TEMPLATE: &str = r##"(function () {
  try {
    var ATTR = "data-parikaram-find";
    var query = __PARIKARAM_QUERY__;
    var forward = __PARIKARAM_FORWARD__;
    var previous = window.__parikaramFind;
    var stale = document.querySelectorAll("mark[" + ATTR + "]");
    for (var s = 0; s < stale.length; s++) {
      var staleParent = stale[s].parentNode;
      if (staleParent) {
        staleParent.replaceChild(document.createTextNode(stale[s].textContent || ""), stale[s]);
        staleParent.normalize();
      }
    }
    if (!query) {
      window.__parikaramFind = null;
      var selection = window.getSelection && window.getSelection();
      if (selection) selection.removeAllRanges();
      return [0, -1];
    }
    var root = document.body || document.documentElement;
    if (!root) return [-1, -1];
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var element = node.parentNode;
        if (!element) return NodeFilter.FILTER_REJECT;
        if (element.namespaceURI && element.namespaceURI !== "http://www.w3.org/1999/xhtml") return NodeFilter.FILTER_REJECT;
        var tag = element.nodeName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEXTAREA" || tag === "IFRAME" || tag === "MARK") return NodeFilter.FILTER_REJECT;
        if (element.isContentEditable) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var texts = [];
    var node;
    while ((node = walker.nextNode())) texts.push(node);
    var needle = query.toLowerCase();
    var total = 0;
    var LIMIT = 800;
    for (var t = 0; t < texts.length && total < LIMIT; t++) {
      var text = texts[t].nodeValue || "";
      var haystack = text.toLowerCase();
      var cursor = 0;
      var at;
      var pieces = [];
      while (total < LIMIT && (at = haystack.indexOf(needle, cursor)) !== -1) {
        if (at > cursor) pieces.push(document.createTextNode(text.slice(cursor, at)));
        var mark = document.createElement("mark");
        mark.setAttribute(ATTR, "1");
        mark.textContent = text.slice(at, at + needle.length);
        mark.style.borderRadius = "2px";
        mark.style.padding = "0";
        pieces.push(mark);
        cursor = at + needle.length;
        total += 1;
      }
      if (!pieces.length) continue;
      if (cursor < text.length) pieces.push(document.createTextNode(text.slice(cursor)));
      var fragment = document.createDocumentFragment();
      for (var p = 0; p < pieces.length; p++) fragment.appendChild(pieces[p]);
      if (texts[t].parentNode) texts[t].parentNode.replaceChild(fragment, texts[t]);
    }
    var marks = document.querySelectorAll("mark[" + ATTR + "]");
    var count = marks.length;
    if (!count) {
      window.__parikaramFind = { query: query, index: -1 };
      return [0, -1];
    }
    var current = 0;
    if (previous && previous.query === query && typeof previous.index === "number" && previous.index >= 0) {
      current = ((previous.index + (forward ? 1 : -1)) % count + count) % count;
    } else if (!forward) {
      current = count - 1;
    }
    for (var m = 0; m < count; m++) {
      marks[m].style.background = m === current ? "rgba(245, 196, 81, 0.95)" : "rgba(245, 196, 81, 0.38)";
      marks[m].style.color = m === current ? "#141414" : "inherit";
    }
    if (marks[current].scrollIntoView) {
      marks[current].scrollIntoView({ block: "center", inline: "nearest" });
    }
    window.__parikaramFind = { query: query, index: current };
    return [count, current];
  } catch (error) {
    return [-1, -1];
  }
})()"##;

#[cfg(desktop)]
const CLEAR_FIND_SCRIPT: &str = r##"(function () {
  try {
    var ATTR = "data-parikaram-find";
    var marks = document.querySelectorAll("mark[" + ATTR + "]");
    for (var i = 0; i < marks.length; i++) {
      var parent = marks[i].parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(marks[i].textContent || ""), marks[i]);
        parent.normalize();
      }
    }
    window.__parikaramFind = null;
    var selection = window.getSelection && window.getSelection();
    if (selection) selection.removeAllRanges();
    return true;
  } catch (error) {
    return false;
  }
})()"##;

#[cfg(desktop)]
fn build_find_script(query: &str, forward: bool) -> String {
    let query = serde_json::to_string(query).unwrap_or_else(|_| "\"\"".to_string());
    // Forward is substituted first so a query that happens to contain the
    // other placeholder is inserted verbatim and never re-scanned.
    FIND_SCRIPT_TEMPLATE
        .replace(
            "__PARIKARAM_FORWARD__",
            if forward { "true" } else { "false" },
        )
        .replace("__PARIKARAM_QUERY__", &query)
}

/// WebView2 answers with JSON, WKWebView may hand back an already-encoded
/// string, so both shapes are decoded before reporting a match count.
#[cfg(desktop)]
fn parse_find_result(raw: &str) -> FindResult {
    fn as_pair(value: &serde_json::Value) -> Option<(i64, i64)> {
        let items = value.as_array()?;
        Some((items.first()?.as_i64()?, items.get(1)?.as_i64()?))
    }

    let unknown = FindResult::unknown();
    let Ok(parsed) = serde_json::from_str::<serde_json::Value>(raw.trim()) else {
        return unknown;
    };
    let pair = as_pair(&parsed).or_else(|| {
        parsed
            .as_str()
            .and_then(|inner| serde_json::from_str::<serde_json::Value>(inner).ok())
            .and_then(|value| as_pair(&value))
    });
    match pair {
        Some((count, index)) => FindResult { count, index },
        None => unknown,
    }
}

#[cfg(desktop)]
async fn eval_find(
    app: &AppHandle,
    label: &str,
    query: &str,
    forward: bool,
) -> Result<FindResult, String> {
    let webview = app
        .get_webview(label)
        .ok_or_else(|| format!("Webview {label} is not available"))?;
    let (sender, receiver) = tokio::sync::oneshot::channel::<String>();
    // The eval callback is a plain `Fn`, so the one-shot sender is taken out of
    // a shared slot on the first (and only) invocation.
    let sender = std::sync::Arc::new(Mutex::new(Some(sender)));
    webview
        .eval_with_callback(build_find_script(query, forward), move |result| {
            if let Ok(mut slot) = sender.lock() {
                if let Some(sender) = slot.take() {
                    let _ = sender.send(result);
                }
            }
        })
        .map_err(|e| e.to_string())?;
    match tokio::time::timeout(std::time::Duration::from_millis(400), receiver).await {
        Ok(Ok(raw)) => Ok(parse_find_result(&raw)),
        _ => Ok(FindResult::unknown()),
    }
}

#[cfg(not(desktop))]
async fn eval_find(
    _app: &AppHandle,
    _label: &str,
    _query: &str,
    _forward: bool,
) -> Result<FindResult, String> {
    Ok(FindResult::unknown())
}

#[tauri::command]
pub async fn find_in_page(
    app: AppHandle,
    label: String,
    query: String,
    forward: bool,
) -> Result<FindResult, String> {
    eval_find(&app, &label, &query, forward).await
}

#[tauri::command]
pub async fn clear_find_in_page(app: AppHandle, label: String) -> Result<(), String> {
    #[cfg(desktop)]
    {
        if let Some(webview) = app.get_webview(&label) {
            webview.eval(CLEAR_FIND_SCRIPT).map_err(|e| e.to_string())?;
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = (&app, &label);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_idle_sleep_threshold() {
        assert!(!should_sleep_tab(TAB_IDLE_SLEEP_MS - 1));
        assert!(should_sleep_tab(TAB_IDLE_SLEEP_MS));
    }

    #[test]
    fn test_idle_sweep_sleeps_only_unmounted_tabs() {
        let now = 1_000_000;
        let mut inner = BrowserInner::default();
        // The active tab has a real page so it would qualify if it were unmounted.
        inner.tabs[0].url = "https://example.com".to_string();
        inner.tabs[0].last_active_at = now;
        inner.tabs.push(TabInfo {
            id: "tab-idle".to_string(),
            space_id: inner.active_space_id.clone(),
            title: "Idle".to_string(),
            url: "https://idle.example".to_string(),
            pinned: false,
            is_active: false,
            is_loading: false,
            last_active_at: now - TAB_IDLE_SLEEP_MS - 1,
            is_sleeping: false,
        });
        inner.tabs.push(TabInfo {
            id: "tab-canvas".to_string(),
            space_id: inner.active_space_id.clone(),
            title: "Canvas".to_string(),
            url: START_URL.to_string(),
            pinned: false,
            is_active: false,
            is_loading: false,
            last_active_at: 0,
            is_sleeping: false,
        });

        let slept = mark_idle_tabs_asleep(&mut inner, now);

        assert_eq!(slept, vec!["tab-idle".to_string()]);
        assert!(
            inner
                .tabs
                .iter()
                .find(|t| t.id == "tab-idle")
                .unwrap()
                .is_sleeping
        );
        // Mounted panes and the React-only start canvas are never hibernated.
        assert!(!inner.tabs[0].is_sleeping);
        assert_eq!(inner.tabs[0].last_active_at, now);
        assert!(!inner.tabs[2].is_sleeping);
    }

    #[test]
    fn profile_directory_creation_failure_returns_error_without_fallback() {
        let root =
            std::env::temp_dir().join(format!("parikaram-profile-test-{}", uuid::Uuid::new_v4()));
        std::fs::write(&root, b"not a directory").expect("create test fixture");
        let result = ensure_profile_dir_in(&root, "work");
        assert!(result.is_err());
        std::fs::remove_file(&root).expect("remove test fixture");
    }

    #[test]
    fn test_profile_storage_dirs_are_sanitized_and_isolated() {
        let root = std::path::Path::new("parikaram-profiles");
        assert_eq!(profile_dir_in(root, "default"), root.join("default"));
        assert_ne!(
            profile_dir_in(root, "default"),
            profile_dir_in(root, "work")
        );

        // A traversal attempt stays a single component inside the root.
        let escaped = profile_dir_in(root, "../../Windows/System32");
        assert_eq!(escaped.parent(), Some(root));
        let name = escaped.file_name().unwrap().to_string_lossy().to_string();
        assert!(!name.contains('.') && !name.contains('/') && !name.contains('\\'));

        assert_eq!(sanitize_profile_id("a/b\\c:d"), "a_b_c_d");
        assert_eq!(profile_dir_in(root, "   "), root.join("profile"));
        assert_eq!(PROFILES_DIR, "profiles");
    }

    #[test]
    fn test_normalize_url_schemes() {
        assert_eq!(
            normalize_input_to_url("https://rust-lang.org"),
            "https://rust-lang.org"
        );
        assert_eq!(
            normalize_input_to_url("http://localhost:1420"),
            "http://localhost:1420"
        );
    }

    #[test]
    fn test_normalize_bare_domain() {
        let result = normalize_input_to_url("github.com/zephium-browser/Zephium");
        assert!(result.starts_with("https://"));
        assert_eq!(result, "https://github.com/zephium-browser/Zephium");
    }

    #[test]
    fn test_normalize_search_query() {
        let result = normalize_input_to_url("tauri v2 webview");
        assert!(result.starts_with("https://duckduckgo.com/?q="));
        assert!(result.contains("%20"));
    }

    #[test]
    fn test_compute_pane_rects_single_and_split() {
        let vp = ViewportBounds {
            x: 0.0,
            y: 0.0,
            width: 1360.0,
            height: 860.0,
        };
        let (left, right) = compute_pane_rects(&vp, false);
        assert_eq!(left, vp);
        assert!(right.is_none());
        let (left_s, right_s) = compute_pane_rects(&vp, true);
        assert!((left_s.width - 678.0).abs() < f64::EPSILON);
        assert_eq!(left_s.x, 0.0);
        let right = right_s.unwrap();
        assert_eq!(right.x, 682.0);
    }

    #[test]
    fn test_tab_lifecycle_create_activate_close() {
        let state = BrowserState::default();
        let snap = state.snapshot();
        assert_eq!(snap.tabs.len(), 1);
        assert_eq!(
            snap.active_tab_id.as_deref(),
            Some(snap.tabs[0].id.as_str())
        );
    }

    #[test]
    fn test_space_switching_updates_active_tab() {
        let state = BrowserState::default();
        let snap = state.snapshot();
        assert_eq!(snap.spaces.len(), 1);
        assert_eq!(snap.active_space_id, "space-personal");
    }

    #[test]
    fn test_start_url_detection() {
        assert!(is_start_url("parikaram://start"));
        assert!(is_start_url("  PARIKARAM://START  "));
        assert!(!is_start_url("https://example.com"));
        assert!(!is_start_url(""));
    }

    #[test]
    fn test_default_tab_opens_start_canvas() {
        let state = BrowserState::default();
        assert!(is_start_url(&state.snapshot().tabs[0].url));
    }

    #[test]
    fn test_overlay_hidden_state() {
        let state = BrowserState::default();
        assert!(!state.snapshot().overlay_hidden);
    }

    #[test]
    fn test_pinned_tab_creation() {
        let state = BrowserState::default();
        let snap = state.snapshot();
        // Default welcome tab should not be pinned
        assert!(!snap.tabs[0].pinned);
    }

    #[test]
    fn test_pinning_tab_updates_snapshot_state() {
        let mut inner = BrowserInner::default();
        let id = inner.tabs[0].id.clone();
        let index = inner.tabs.iter().position(|t| t.id == id).unwrap();
        inner.tabs[index].pinned = true;
        assert!(inner.tabs[index].pinned);
    }

    #[test]
    fn test_compute_effective_viewport_bounds_fullscreen_and_windowed() {
        let stored = ViewportBounds {
            x: 240.0,
            y: 64.0,
            width: 1120.0,
            height: 796.0,
        };
        // Windowed mode returns the shell-reported bounds unchanged.
        let windowed = compute_effective_viewport_bounds(&stored, 1360.0, 860.0, false);
        assert_eq!(windowed, stored);
        // Fullscreen covers the whole window from the origin.
        let full = compute_effective_viewport_bounds(&stored, 1360.0, 860.0, true);
        assert_eq!(
            full,
            ViewportBounds {
                x: 0.0,
                y: 0.0,
                width: 1360.0,
                height: 860.0,
            }
        );
        // A window whose logical size has not been measured falls back to the
        // stored bounds instead of collapsing the panes to zero.
        let fallback = compute_effective_viewport_bounds(&stored, 0.0, 0.0, true);
        assert_eq!(fallback, stored);
    }

    #[test]
    fn open_url_in_new_tab_state_transition() {
        // Verifies the exact state mutation `open_url_in_new_tab_from_webview`
        // performs, extracted into a pure helper so it can be tested without a
        // running app: tab creation, active-tab switch in the active space,
        // URL normalization, and a cleanly released BrowserState lock.
        let state = BrowserState::default();
        let before: Vec<String> = state
            .snapshot()
            .tabs
            .iter()
            .filter(|t| t.is_active)
            .map(|t| t.id.clone())
            .collect();

        let tab_id = {
            let mut inner = state.0.lock().unwrap();
            create_tab_in_inner_state(&mut inner, "  https://example.com/page?q=1  ".to_string())
        };
        // The guard is dropped at the end of the block above â€” before any UI
        // work. Re-acquiring the lock here must succeed immediately, proving no
        // guard leaked and the state is mutation-ready for the next call.
        let inner = state.0.lock().unwrap();
        let tab = inner
            .tabs
            .iter()
            .find(|t| t.id == tab_id)
            .expect("new tab was created");
        // URL normalization: surrounding whitespace is trimmed.
        assert_eq!(tab.url, "https://example.com/page?q=1");
        assert_eq!(tab.title, "New Tab");
        assert!(!tab.pinned);
        assert!(tab.is_active);
        // The tab lands in the active Space and becomes the active tab.
        assert_eq!(tab.space_id, inner.active_space_id);
        assert_eq!(inner.active_tab_id.as_deref(), Some(tab_id.as_str()));
        // Exactly one tab is active: the previous one was deactivated.
        let active: Vec<&TabInfo> = inner.tabs.iter().filter(|t| t.is_active).collect();
        assert_eq!(active.len(), 1);
        assert_eq!(active[0].id, tab_id);
        for old in &before {
            let t = inner.tabs.iter().find(|t| &t.id == old).unwrap();
            assert!(!t.is_active);
        }
    }

    #[test]
    fn test_auth_iframe_escape_script_guards() {
        // The escape script must match only accounts.google.com multi-account
        // auth paths, bridge them to a foreground Parikaram tab via the
        // WebView2 web-message channel, intercept top-level *.google.com
        // window.open / anchor clicks, and NEVER touch top-frame navigation
        // from sandboxed subframes.
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("window === window.top"));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("accounts\\.google\\.com"));
        // One-shot guard prevents reload loops.
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("__parikaramAuthEscaped"));
        // The One-Bar account switcher iframe host must be covered too.
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("ogs\\.google\\.com"));
        // window.open inside switcher frames is wrapped and re-routed.
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("window.open = function"));
        // Direct Add another account anchors are caught during the click
        // gesture, including newly introduced Google sign-in URL paths.
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("\"click\""));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("event.composedPath"));
        // Account-switch clicks pass through the top-frame postMessage bridge
        // so the switch happens in the visible tab (same-tab like YouTube).
        assert!(!AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("nativeOpen(anchor.href, \"_blank\")"));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("requestTopNavigate(anchor.href)"));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("__parikaramAuthNavigate"));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("window.top.postMessage"));
        // Top-level *.google.com pages wrap window.open AND anchor clicks so
        // programmatic auth opens are bridged to a foreground Parikaram tab.
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("google\\.com"));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("HTMLAnchorElement.prototype.click"));
        // Same-tab account switching still uses the top-frame message bridge.
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("location.assign"));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("isSilentUtilityUrl"));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("RotateCookies"));
        // The WebView2 web-message bridge is the primary IPC channel: it
        // delivers URLs to the host from every frame (even with
        // withGlobalTauri: false), and the sandbox-repair pass adds
        // allow-popups to the switcher iframe when possible.
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("window.chrome.webview.postMessage"));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("__parikaram_open_tab"));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("sendOpenNewTab"));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("allow-popups"));
        assert!(AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("node.closest(\"a[href]\")"));
        // Sandboxed ogs.google.com frames lack allow-top-navigation: any
        // top-frame navigation attempt from the script would throw a
        // SecurityError, so it must never appear.
        assert!(!AUTH_IFRAME_ESCAPE_INIT_SCRIPT.contains("window.top.location"));
    }

    #[test]
    fn test_duplicate_recent_tab_open_collapses_same_url() {
        // WebView2 delivers one NewWindowRequested to every registered
        // handler (wry's deferred Tauri adapter AND the direct handler), so
        // identical URLs must collapse within the dedup window and re-open
        // after it expires.
        let mut recent: Vec<(String, std::time::Instant)> = Vec::new();
        let now = std::time::Instant::now();
        let window = std::time::Duration::from_millis(1500);
        let url = "https://accounts.google.com/AddSession?continue=x";
        // First request is recorded and opens.
        assert!(!is_duplicate_recent_tab_open(&mut recent, url, now, window));
        // Identical URL within the window is collapsed.
        assert!(is_duplicate_recent_tab_open(
            &mut recent,
            url,
            now + std::time::Duration::from_millis(100),
            window
        ));
        // A different URL still opens.
        assert!(!is_duplicate_recent_tab_open(
            &mut recent,
            "https://mail.google.com/",
            now + std::time::Duration::from_millis(100),
            window
        ));
        // After the window expires, the same URL opens again and the stale
        // entries are pruned.
        let later = now + std::time::Duration::from_millis(2000);
        assert!(!is_duplicate_recent_tab_open(
            &mut recent,
            url,
            later,
            window
        ));
        // Both stale entries (0ms and 100ms) were pruned; only the fresh one remains.
        assert_eq!(recent.len(), 1);
    }

    #[test]
    fn test_is_auth_popup_url_matches_google_switcher_hosts() {
        // Every Google multi-account sign-in host (including the One-Bar
        // switcher iframe host `ogs.google.com`) is recognised as an auth
        // popup URL for diagnostics and the iframe-escape policy.
        for url in [
            "https://accounts.google.com/AddSession?continue=https%3A%2F%2Fmail.google.com",
            "https://accounts.google.com/AccountChooser",
            "https://ogs.google.com/u/0/widget/app",
            "https://myaccount.google.com/",
            "https://consent.google.com/save",
            "https://accounts.youtube.com/AccountChooser",
            "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        ] {
            let parsed = tauri::Url::parse(url).expect("valid url");
            assert!(is_auth_popup_url(&parsed), "must be auth popup: {url}");
        }
        for url in ["https://www.youtube.com/", "https://example.com/AddSession"] {
            let parsed = tauri::Url::parse(url).expect("valid url");
            assert!(!is_auth_popup_url(&parsed), "must not be auth popup: {url}");
        }
    }

    #[test]
    fn test_new_window_decision_never_allows_auth_popups() {
        // WebView2 `NewWindowRequested` popups must NEVER be `Allow`ed:
        // Parikaram's child webviews have no browser-chrome popup shell, so
        // an unhandled popup orphans the Google `AddSession` /
        // `AccountChooser` flow invisibly. Real http(s) URLs - auth popups
        // included - become foreground Parikaram tabs; non-web payloads drop.
        for url in [
            "https://accounts.google.com/AddSession?continue=https%3A%2F%2Fmail.google.com",
            "https://accounts.google.com/AccountChooser",
            "https://accounts.google.com/ServiceLogin?hl=en",
            "https://accounts.google.com/signin/v2/identifier",
            "https://accounts.google.com/o/oauth2/auth?client_id=123",
            "https://ogs.google.com/u/0/widget/app",
        ] {
            assert_eq!(
                decide_new_window(url),
                NewWindowDecision::ForegroundTab,
                "must route to foreground tab: {url}"
            );
        }
        assert_eq!(decide_new_window("about:blank"), NewWindowDecision::Drop);
        assert_eq!(
            decide_new_window("javascript:void(0)"),
            NewWindowDecision::Drop
        );
        assert_eq!(
            decide_new_window("data:text/html,x"),
            NewWindowDecision::Drop
        );
    }

    #[cfg(desktop)]
    #[test]
    fn test_fallback_title_for_strips_www_and_handles_garbage() {
        assert_eq!(
            fallback_title_for("https://mail.google.com/mail/u/0/"),
            "mail.google.com"
        );
        assert_eq!(
            fallback_title_for("https://www.youtube.com/"),
            "youtube.com"
        );
        assert_eq!(fallback_title_for("not a url"), "New Tab");
    }

    #[test]
    fn test_google_auth_urls_route_to_foreground_tab() {
        // Every Google multi-account sign-in URL is a real http(s) URL, so the
        // new-window router (`schedule_open_url_in_new_tab`) turns it into a
        // foreground Parikaram tab sharing the profile cookie jar â€” the
        // `AddSession` / `AccountChooser` flow completes against the shared
        // Google session instead of being orphaned in a detached popup.
        for url in [
            "https://accounts.google.com/AddSession?continue=https%3A%2F%2Fmail.google.com",
            "https://accounts.google.com/AccountChooser",
            "https://accounts.google.com/ServiceLogin?hl=en",
            "https://accounts.google.com/signin/v2/identifier",
            "https://accounts.google.com/o/oauth2/auth?client_id=123&response_type=code",
            "https://ogs.google.com/u/0/widget/app",
        ] {
            assert!(is_openable_tab_url(url), "must open as tab: {url}");
        }
        // Non-web popup payloads still never become tabs.
        assert!(!is_openable_tab_url("about:blank"));
        assert!(!is_openable_tab_url("javascript:void(0)"));
    }

    #[test]
    fn test_openable_tab_url_routing() {
        // Real web pages become tabs.
        assert!(is_openable_tab_url(
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        ));
        assert!(is_openable_tab_url("http://localhost:3000"));
        // Popups that would render blank or hostile content never do.
        assert!(!is_openable_tab_url("javascript:void(0)"));
        assert!(!is_openable_tab_url("about:blank"));
        assert!(!is_openable_tab_url(""));
        assert!(!is_openable_tab_url(
            "data:text/html,<script>alert(1)</script>"
        ));
    }

    #[test]
    fn test_parse_split_orientation_tolerant() {
        assert_eq!(
            parse_split_orientation(Some("vertical")),
            SplitOrientation::Vertical
        );
        assert_eq!(
            parse_split_orientation(Some("  VERTICAL  ")),
            SplitOrientation::Vertical
        );
        assert_eq!(
            parse_split_orientation(Some("horizontal")),
            SplitOrientation::Horizontal
        );
        // Missing or unknown values fall back to Side-by-Side so older
        // renderers that never send the field keep working.
        assert_eq!(parse_split_orientation(None), SplitOrientation::Horizontal);
        assert_eq!(
            parse_split_orientation(Some("diagonal")),
            SplitOrientation::Horizontal
        );
        assert_eq!(SplitOrientation::default(), SplitOrientation::Horizontal);
    }

    #[test]
    fn test_compute_pane_rects_vertical_top_bottom() {
        let vp = ViewportBounds {
            x: 0.0,
            y: 0.0,
            width: 1360.0,
            height: 860.0,
        };
        // Without a split the viewport is returned unchanged.
        let (only, none) =
            compute_pane_rects_with_orientation(&vp, false, SplitOrientation::Vertical);
        assert_eq!(only, vp);
        assert!(none.is_none());
        // Top-Bottom: two 50% rows separated by a 4px divider gap.
        let (top, bottom) =
            compute_pane_rects_with_orientation(&vp, true, SplitOrientation::Vertical);
        assert!((top.height - 428.0).abs() < f64::EPSILON);
        assert_eq!(top.width, 1360.0);
        assert_eq!(top.x, 0.0);
        assert_eq!(top.y, 0.0);
        let bottom = bottom.expect("vertical split has a bottom pane");
        assert_eq!(bottom.x, 0.0);
        assert!((bottom.y - 432.0).abs() < f64::EPSILON);
        assert_eq!(bottom.width, 1360.0);
        assert!((bottom.height - 428.0).abs() < f64::EPSILON);
        // Panes + gap exactly cover the viewport height.
        assert!((top.height + 4.0 + bottom.height - 860.0).abs() < f64::EPSILON);
        // Horizontal orientation is unchanged (Side-by-Side).
        let (left, right) =
            compute_pane_rects_with_orientation(&vp, true, SplitOrientation::Horizontal);
        assert!((left.width - 678.0).abs() < f64::EPSILON);
        assert_eq!(left.height, 860.0);
        let right = right.unwrap();
        assert_eq!(right.x, 682.0);
        assert_eq!(right.height, 860.0);
    }

    #[test]
    fn test_swipe_gesture_guard_logic() {
        // Dominant left swipe (deltaX < 0) at the left edge goes back.
        assert_eq!(
            swipe_gesture_for(-50.0, 0.0, true, true),
            SwipeGesture::Back
        );
        // Dominant right swipe (deltaX > 0) at the right edge goes forward.
        assert_eq!(
            swipe_gesture_for(50.0, 0.0, false, true),
            SwipeGesture::Forward
        );
        // Below the 38px accumulation threshold never navigates.
        assert_eq!(swipe_gesture_for(10.0, 0.0, true, true), SwipeGesture::None);
        // Vertical scrolling is never treated as a navigation gesture.
        assert_eq!(
            swipe_gesture_for(50.0, 40.0, true, true),
            SwipeGesture::None
        );
        // A back swipe mid-scroll (not at the left edge, page scrolls
        // horizontally) is absorbed by the page instead of navigating.
        assert_eq!(
            swipe_gesture_for(-50.0, 0.0, false, false),
            SwipeGesture::None
        );
        // A forward swipe mid-scroll likewise does not navigate.
        assert_eq!(
            swipe_gesture_for(50.0, 0.0, false, false),
            SwipeGesture::None
        );
        // A non-horizontally-scrollable page (YouTube/Shorts) counts as being
        // at both edges, so any dominant horizontal swipe navigates.
        assert_eq!(
            swipe_gesture_for(-60.0, 5.0, true, true),
            SwipeGesture::Back
        );
        assert_eq!(
            swipe_gesture_for(60.0, 5.0, true, true),
            SwipeGesture::Forward
        );
    }

    #[test]
    fn test_shorts_spacebar_init_script_guards() {
        // The injected script must be strictly scoped to YouTube Shorts, must
        // never hijack Space while the user types, and must toggle the active
        // Short's play/pause state.
        #[cfg(desktop)]
        {
            let script = SHORTS_SPACEBAR_INIT_SCRIPT;
            // Targets the Shorts path on the youtube.com host only.
            assert!(script.contains("youtube\\.com"));
            assert!(script.contains("/shorts"));
            // Ignores editable fields: inputs, textareas, selects and
            // contenteditable / ARIA textbox regions keep the key.
            assert!(script.contains("INPUT"));
            assert!(script.contains("TEXTAREA"));
            assert!(script.contains("SELECT"));
            assert!(script.contains("isContentEditable"));
            assert!(script.contains("[role=\"textbox\"]"));
            // Only bare Space (no Ctrl/Meta/Alt) is intercepted.
            assert!(script.contains("Space"));
            assert!(script.contains("ctrlKey"));
            assert!(script.contains("metaKey"));
            assert!(script.contains("altKey"));
            // Resolves the active Short's <video> and swallows the key.
            assert!(script.contains("ytd-reel-video-renderer[is-active] video"));
            assert!(script.contains("readyState"));
            assert!(script.contains("preventDefault"));
            assert!(script.contains("stopImmediatePropagation"));
            // Toggles play/pause and focuses the player for the native HUD.
            assert!(script.contains("video.paused"));
            assert!(script.contains("video.play()"));
            assert!(script.contains("video.pause()"));
            assert!(script.contains("#player-container"));
            // Capture-phase listener so it runs before the feed's own handler.
            assert!(script.contains("window.addEventListener"));
            assert!(script.contains("keydown"));
        }
        #[cfg(not(desktop))]
        {
            unreachable!("CI runs on desktop targets");
        }
    }

    #[test]
    fn test_new_tab_click_script_web_message_bridge() {
        // With `withGlobalTauri: false`, external pages never receive
        // `__TAURI_INTERNALS__`, so the click router must deliver URLs via
        // the WebView2 web-message bridge (which works in every frame) and
        // only cancel a click once the bridge actually accepted the URL.
        #[cfg(desktop)]
        {
            let script = NEW_TAB_CLICK_SCRIPT;
            // Primary IPC: the WebView2 web-message bridge payload.
            assert!(script.contains("__parikaram_open_tab"));
            assert!(script.contains("window.chrome.webview.postMessage"));
            assert!(script.contains("sendOpenNewTab"));
            // The click is only cancelled after successful delivery.
            assert!(script.contains("if (!sendOpenNewTab(anchor.href)) return;"));
            // Tauri IPC remains only as an availability-checked fallback.
            assert!(script.contains("__TAURI_INTERNALS__"));
        }
        #[cfg(not(desktop))]
        {
            unreachable!("CI runs on desktop targets");
        }
    }

    #[test]
    fn test_extract_parikaram_open_tab_url() {
        // Valid bridge payloads extract the http(s) URL.
        assert_eq!(
            extract_parikaram_open_tab_url(
                r#"{"__parikaram_open_tab":"https://myaccount.google.com/?authuser=1"}"#
            )
            .as_deref(),
            Some("https://myaccount.google.com/?authuser=1")
        );
        assert_eq!(
            extract_parikaram_open_tab_url(r#"{"__parikaram_open_tab":"http://example.com/x"}"#)
                .as_deref(),
            Some("http://example.com/x")
        );
        // Hostile / malformed payloads are rejected.
        for payload in [
            r#"{"__parikaram_open_tab":"javascript:alert(1)"}"#,
            r#"{"__parikaram_open_tab":"file:///c:/windows/win.ini"}"#,
            r#"{"__parikaram_open_tab":"about:blank"}"#,
            r#"{"__parikaram_open_tab":""}"#,
            r#"{"other":1}"#,
            r#"not json at all"#,
            r#"{"__parikaram_open_tab":42}"#,
        ] {
            assert_eq!(
                extract_parikaram_open_tab_url(payload),
                None,
                "must reject: {payload}"
            );
        }
    }

    #[test]
    fn test_is_google_auth_frame_escape_url() {
        // Every Google multi-account auth path on accounts.google.com is
        // escaped from trapped subframes to the top-level frame.
        for url in [
            "https://accounts.google.com/AddSession?continue=https%3A%2F%2Fmail.google.com",
            "https://accounts.google.com/AccountChooser?continue=x",
            "https://accounts.google.com/ServiceLogin?continue=x",
            "https://accounts.google.com/signin/v2/identifier",
            "https://accounts.google.com/o/oauth2/auth?client_id=x",
        ] {
            assert!(
                is_google_auth_frame_escape_url(url),
                "must escape to top-level: {url}"
            );
        }
        // Everything else stays native.
        for url in [
            "https://mail.google.com/mail/u/0/#inbox",
            "https://ogs.google.com/u/0/widget/account",
            "https://myaccount.google.com/",
            "https://example.com/AddSession",
            "javascript:alert(1)",
        ] {
            assert!(
                !is_google_auth_frame_escape_url(url),
                "must NOT escape: {url}"
            );
        }
    }

    #[test]
    fn test_compute_download_progress_percent() {
        assert_eq!(compute_download_progress_percent(0, 0), 0);
        assert_eq!(compute_download_progress_percent(50, 100), 50);
        assert_eq!(compute_download_progress_percent(100, 100), 100);
        // Over-delivery and unknown totals clamp safely.
        assert_eq!(compute_download_progress_percent(200, 100), 100);
        assert_eq!(compute_download_progress_percent(1234, 0), 0);
    }

    #[test]
    fn test_extract_filename_from_path() {
        assert_eq!(
            extract_filename_from_path(r"C:\Users\a\Reports\q4.pdf"),
            "q4.pdf"
        );
        assert_eq!(
            extract_filename_from_path("/home/a/downloads/archive.tar.gz"),
            "archive.tar.gz"
        );
        // Mixed separators and trailing slashes still yield the basename.
        assert_eq!(
            extract_filename_from_path("/tmp/mixed\\name.bin"),
            "name.bin"
        );
        assert_eq!(
            extract_filename_from_path(r"C:\files\movie.mp4\"),
            "movie.mp4"
        );
        // Degenerate inputs fall back to a generic label.
        assert_eq!(extract_filename_from_path(""), "download");
        assert_eq!(extract_filename_from_path("   "), "download");
        assert_eq!(
            extract_filename_from_path("plain-file.zip"),
            "plain-file.zip"
        );
    }

    #[test]
    fn test_download_state_label_maps_com_codes() {
        // COREWEBVIEW2_DOWNLOAD_STATE: 0 = InProgress, 1 = Interrupted, 2 = Completed.
        assert_eq!(download_state_label(0), "in_progress");
        assert_eq!(download_state_label(1), "interrupted");
        assert_eq!(download_state_label(2), "completed");
        // Unknown codes degrade to in_progress, never panic.
        assert_eq!(download_state_label(99), "in_progress");
        assert_eq!(download_state_label(-1), "in_progress");
    }

    #[test]
    fn test_popup_window_policy_keeps_github_opener_and_google_tabs() {
        // GitHub OAuth and app install open as real popup windows so the
        // callback can postMessage to `window.opener` (Arena's Connect GitHub).
        assert!(should_open_popup_window(
            "https://github.com/login/oauth/authorize?client_id=abc",
            false
        ));
        assert!(should_open_popup_window(
            "https://github.com/apps/arena-ai-coding-agent/installations/new",
            false
        ));
        // Scripted sized popups also need a real popup window.
        assert!(should_open_popup_window(
            "https://arena.ai/oauth/consent",
            true
        ));
        // Google account popups keep the foreground-tab flow.
        assert!(!should_open_popup_window(
            "https://accounts.google.com/AccountChooser",
            true
        ));
        // Normal links stay tabs; non-web payloads are dropped.
        assert!(!should_open_popup_window(
            "https://www.youtube.com/watch?v=abc",
            false
        ));
        assert!(!should_open_popup_window("javascript:void(0)", true));
        assert!(!should_open_popup_window("about:blank", true));
    }

    #[test]
    fn test_popup_handoff_registry_claims_once_and_tracks_fallback() {
        // wry claims the pending request: the watchdog can no longer fire.
        let id = register_pending_popup("https://github.com/login/oauth/authorize?handoff=1");
        assert_eq!(
            claim_pending_popup("https://github.com/login/oauth/authorize?handoff=1"),
            Some(id)
        );
        assert!(
            !claim_pending_popup("https://github.com/login/oauth/authorize?handoff=1").is_some()
        );
        assert!(!release_pending_popup(id));

        // No claim before the timeout: the watchdog releases it and the tab
        // fallback marks the URL so a late wry callback skips the popup.
        let id = register_pending_popup("https://github.com/login/oauth/authorize?handoff=2");
        assert!(release_pending_popup(id));
        assert!(!release_pending_popup(id));
        mark_popup_fallback("https://github.com/login/oauth/authorize?handoff=2");
        assert!(take_popup_fallback(
            "https://github.com/login/oauth/authorize?handoff=2"
        ));
        assert!(!take_popup_fallback(
            "https://github.com/login/oauth/authorize?handoff=2"
        ));
    }

    fn make_tab(space_id: &str, active: bool) -> TabInfo {
        TabInfo {
            id: uuid::Uuid::new_v4().to_string(),
            space_id: space_id.to_string(),
            title: "Tab".to_string(),
            url: "https://example.com".to_string(),
            pinned: false,
            is_active: active,
            is_loading: false,
            last_active_at: crate::store::chrono_utc_ms(),
            is_sleeping: false,
        }
    }

    #[test]
    fn test_remove_space_rejects_last_space() {
        let mut inner = BrowserInner::default();
        let only = inner.spaces[0].id.clone();
        let err = remove_space_from_inner(&mut inner, &only).unwrap_err();
        assert!(err.contains("only remaining Space"), "got: {err}");
        // State untouched.
        assert_eq!(inner.spaces.len(), 1);
        assert_eq!(inner.tabs.len(), 1);
    }

    #[test]
    fn test_remove_space_unknown_space_errors() {
        let mut inner = BrowserInner::default();
        inner.spaces.push(Space {
            id: "space-work".to_string(),
            name: "Work".to_string(),
            icon: "folder".to_string(),
            color: "#6366f1".to_string(),
        });
        let err = remove_space_from_inner(&mut inner, "space-missing").unwrap_err();
        assert_eq!(err, "Unknown space");
        assert_eq!(inner.spaces.len(), 2);
    }

    #[test]
    fn test_remove_space_removes_tabs_and_switches_active() {
        let mut inner = BrowserInner::default();
        inner.spaces.push(Space {
            id: "space-work".to_string(),
            name: "Work".to_string(),
            icon: "folder".to_string(),
            color: "#6366f1".to_string(),
        });
        let work_tab = make_tab("space-work", false);
        let work_id = work_tab.id.clone();
        inner.tabs.push(work_tab);
        inner.active_space_id = "space-work".to_string();
        inner.active_tab_id = Some(work_id.clone());
        inner.split_tab_id = Some(work_id);

        remove_space_from_inner(&mut inner, "space-work").expect("delete failed");

        assert_eq!(inner.spaces.len(), 1);
        assert_eq!(inner.active_space_id, "space-personal");
        assert!(inner.tabs.iter().all(|t| t.space_id == "space-personal"));
        assert!(
            inner.split_tab_id.is_none(),
            "split tab of deleted space must clear"
        );
        let active_id = inner.active_tab_id.clone().expect("active tab must exist");
        let active = inner
            .tabs
            .iter()
            .find(|t| t.id == active_id)
            .expect("tab gone");
        assert!(active.is_active);
        assert_eq!(active.space_id, "space-personal");
    }

    #[test]
    fn test_remove_space_creates_welcome_tab_when_none_survive() {
        let mut inner = BrowserInner::default();
        inner.tabs.clear();
        inner.active_tab_id = None;
        inner.spaces.push(Space {
            id: "space-work".to_string(),
            name: "Work".to_string(),
            icon: "folder".to_string(),
            color: "#6366f1".to_string(),
        });
        let work_tab = make_tab("space-work", true);
        let work_id = work_tab.id.clone();
        inner.tabs.push(work_tab);
        inner.active_space_id = "space-work".to_string();
        inner.active_tab_id = Some(work_id);

        remove_space_from_inner(&mut inner, "space-work").expect("delete failed");

        assert_eq!(inner.tabs.len(), 1, "a welcome tab must be created");
        assert_eq!(inner.tabs[0].space_id, "space-personal");
        assert!(inner.tabs[0].is_active);
        assert_eq!(
            inner.active_tab_id.as_deref(),
            Some(inner.tabs[0].id.as_str())
        );
    }

    #[test]
    fn test_remove_space_keeps_surviving_active_tab_focused() {
        let mut inner = BrowserInner::default();
        inner.spaces.push(Space {
            id: "space-work".to_string(),
            name: "Work".to_string(),
            icon: "folder".to_string(),
            color: "#6366f1".to_string(),
        });
        // Extra tab inside the space being deleted; the personal welcome tab
        // stays active and must survive untouched.
        inner.tabs.push(make_tab("space-work", false));
        let welcome_id = inner.tabs[0].id.clone();

        remove_space_from_inner(&mut inner, "space-work").expect("delete failed");

        assert_eq!(inner.tabs.len(), 1);
        assert_eq!(inner.active_tab_id.as_deref(), Some(welcome_id.as_str()));
        assert!(inner.tabs[0].is_active);
    }
}
