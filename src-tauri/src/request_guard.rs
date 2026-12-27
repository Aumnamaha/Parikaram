//! Native request-level interception for child webviews.
//!
//! Tauri's `WebviewBuilder::on_web_resource_request` only runs for the app's own
//! `tauri://` protocol on desktop, so the Shields rule engine is attached to the
//! platform webview instead. On Windows the WebView2 adapter filters every
//! subresource of a tab (scripts, pixels, beacons, XHR/fetch) and answers a
//! blocked request with an empty `204`, so the request never leaves the webview
//! process and no tracker script is ever executed.

use tauri::AppHandle;

/// One tab's handle on the shared Shields engine. Held by that webview's
/// request handler, it is what attributes a block to the tab's counter.
#[cfg(windows)]
struct ShieldGate {
    app: AppHandle,
    tab_id: String,
}

#[cfg(windows)]
impl ShieldGate {
    fn blocks(&self, url: &str, source_url: &str) -> bool {
        use tauri::Manager;

        let Some(state) = self.app.try_state::<crate::adblock::AdblockState>() else {
            return false;
        };
        let Ok(mut engine) = state.0.lock() else {
            return false;
        };
        engine.blocks_request(url, source_url, &self.tab_id)
    }
}

/// True when a `Sec-Fetch-Dest` header marks an iframe / embedded document
/// rather than a top-level page navigation. Ad networks serve most ads inside
/// iframes, and WebView2 reports a subframe navigation with the DOCUMENT
/// resource context, so the filter must see DOCUMENT requests - but only block
/// them when this header proves they are subframes. A missing header keeps the
/// request allowed so normal browsing is never broken.
pub fn is_subframe_document_dest(dest: &str) -> bool {
    matches!(
        dest.trim().to_ascii_lowercase().as_str(),
        "iframe" | "frame" | "fencedframe" | "embed" | "object"
    )
}

/// Filters every request of a freshly created child webview, so even the first
/// subresource of a page goes through the engine.
#[cfg(windows)]
pub fn install(app: &AppHandle, webview: &tauri::Webview, tab_id: &str) {
    use tauri::Emitter;
    use webview2_com::{
        take_pwstr, Microsoft::Web::WebView2::Win32::*, WebResourceRequestedEventHandler,
    };
    use windows::core::{w, PWSTR};

    /// Top-level documents are navigations, which the tab's own navigation
    /// handler governs. Subframe documents (ad iframes), images, scripts,
    /// beacons and XHR/fetch calls carry ads and tracking, so those are the
    /// contexts that get filtered.
    const FILTERED_CONTEXTS: &[COREWEBVIEW2_WEB_RESOURCE_CONTEXT] = &[
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_STYLESHEET,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FONT,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_PING,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_OTHER,
    ];

    let gate = ShieldGate {
        app: app.clone(),
        tab_id: tab_id.to_string(),
    };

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
                for context in FILTERED_CONTEXTS {
                    let _ = core.AddWebResourceRequestedFilter(w!("*"), *context);
                }

                let handler = WebResourceRequestedEventHandler::create(Box::new(
                move |sender: Option<ICoreWebView2>,
                      args: Option<ICoreWebView2WebResourceRequestedEventArgs>| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    // Covered by the surrounding `unsafe` block: the callback
                    // body stays on the UI thread that owns these objects.
                    let mut context = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
                    args.ResourceContext(&mut context)?;

                    let request = args.Request()?;
                    let mut raw = PWSTR::null();
                    request.Uri(&mut raw)?;
                    let url = take_pwstr(raw);

                    // Main-frame navigations stay with the tab's navigation
                    // handler; only iframe / embedded documents are filtered.
                    if context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT {
                        let mut dest = PWSTR::null();
                        let destination = request
                            .Headers()
                            .ok()
                            .and_then(|headers| {
                                headers.GetHeader(w!("Sec-Fetch-Dest"), &mut dest).ok()
                            })
                            .map(|_| take_pwstr(dest))
                            .unwrap_or_default();
                        if !is_subframe_document_dest(&destination) {
                            return Ok(());
                        }
                    }

                    // The page that owns the request, for the per-site toggle.
                    let source_url = sender
                        .and_then(|sender| {
                            let mut page = PWSTR::null();
                            sender.Source(&mut page).ok()?;
                            page.to_string().ok()
                        })
                        .unwrap_or_default();

                    if !gate.blocks(&url, &source_url) {
                        return Ok(());
                    }

                    // An empty 204 is answered locally: the request never
                    // reaches the network and the page sees an empty body.
                    let response =
                        environment.CreateWebResourceResponse(None, 204, w!("No Content"), w!(""))?;
                    args.SetResponse(&response)?;

                    let _ = gate.app.emit(crate::adblock::SHIELD_BLOCKED_EVENT, ());
                    Ok(())
                },
            ));

                let mut token = 0;
                if let Err(error) = core.add_WebResourceRequested(&handler, &mut token) {
                    eprintln!("Failed to attach the request filter: {error}");
                }
            }
        });
}

/// WKWebView and WebKitGTK reach the network through wry without exposing a
/// pre-request hook, so those backends keep the injected shield bootstrap.
#[cfg(not(windows))]
pub fn install(_app: &AppHandle, _webview: &tauri::Webview, _tab_id: &str) {
    static LOGGED: std::sync::Once = std::sync::Once::new();
    LOGGED.call_once(|| {
        eprintln!(
            "[shield] Native request-level blocking is only active on Windows; non-Windows builds rely on page-side shields."
        );
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_subframe_document_dest_detection() {
        assert!(is_subframe_document_dest("iframe"));
        assert!(is_subframe_document_dest(" IFrame "));
        assert!(is_subframe_document_dest("frame"));
        assert!(is_subframe_document_dest("embed"));
        assert!(is_subframe_document_dest("object"));
        // Top-level navigations and missing headers stay allowed.
        assert!(!is_subframe_document_dest("document"));
        assert!(!is_subframe_document_dest(""));
        assert!(!is_subframe_document_dest("script"));
    }
}
