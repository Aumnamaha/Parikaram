import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { SplitSquareHorizontal, X } from "lucide-react";
import type { BrowserSnapshot } from "../types/browser";
import { getHost } from "../lib/url";
import { isStartUrl } from "../lib/start-page";
import { HAS_TAURI } from "../lib/tauri";
import { StartCanvas } from "./StartCanvas";
import { FindBar } from "./FindBar";
import { PermissionPrompt } from "./PermissionPrompt";
import type { PermissionRequest } from "../types/permissions";

interface ViewportHostProps {
  snap: BrowserSnapshot | null;
  onRefresh: () => void;
  blockedCount?: number;
  isActive?: boolean;
  findOpen?: boolean;
  onFindClose?: () => void;
  /** Pending page permission for this tab, if any. */
  permissionRequest?: PermissionRequest | null;
  permissionBusy?: boolean;
  onPermissionRespond?: (decision: "allow" | "deny", persist: boolean) => void;
  /** New Tab ambient photo backdrop (Settings → Appearance, v0.3.25). */
  wallpaperEnabled?: boolean;
}

export function ViewportHost({
  snap,
  onRefresh,
  blockedCount = 0,
  isActive = true,
  findOpen = false,
  onFindClose,
  permissionRequest = null,
  permissionBusy = false,
  onPermissionRespond,
  wallpaperEnabled = true,
}: ViewportHostProps) {
  // Native child webviews are positioned from this rect, so the find pill keeps
  // its own strip instead of being painted underneath the page surface.
  const pageRef = useRef<HTMLDivElement>(null);
  const debounceTimer = useRef<number | null>(null);

  useEffect(() => {
    if (!HAS_TAURI || !pageRef.current) return;

    const sendBounds = () => {
      if (!pageRef.current) return;
      const rect = pageRef.current.getBoundingClientRect();
      invoke("set_viewport_bounds", {
        bounds: {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        },
      }).catch(console.error);
    };

    const observer = new ResizeObserver(() => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      debounceTimer.current = window.setTimeout(sendBounds, 16);
    });

    observer.observe(pageRef.current);
    sendBounds(); // Initial bounds — browser.rs sync handles null snap gracefully

    const onWindowResize = () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      debounceTimer.current = window.setTimeout(sendBounds, 16);
    };
    window.addEventListener("resize", onWindowResize);

    return () => {
      observer.disconnect();
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      window.removeEventListener("resize", onWindowResize);
    };
  }, []); // Run once; ResizeObserver auto-updates

  const activeTab = snap?.tabs.find((t) => t.id === snap.active_tab_id) ?? null;
  const splitTab = snap?.split_tab_id ? snap.tabs.find((t) => t.id === snap.split_tab_id) : null;
  const startSurface = isStartUrl(activeTab?.url);
  const findLabel = snap?.active_tab_id ? `tab-${snap.active_tab_id}` : null;
  const showFind = findOpen && findLabel !== null && !startSurface && !!onFindClose;

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--viewport-bg)]">
      {showFind && onFindClose && <FindBar label={findLabel} onClose={onFindClose} />}

      {/* Same strip as the find bar: a native webview covers `pageRef`, so the
          prompt is mounted beside it and shrinks the page surface instead. */}
      {permissionRequest && onPermissionRespond && (
        <PermissionPrompt
          request={permissionRequest}
          busy={permissionBusy}
          onRespond={onPermissionRespond}
        />
      )}

      <div ref={pageRef} className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* ── Spatial start canvas ── */}
        {snap && startSurface ? (
          <StartCanvas
            key={`${snap.active_space_id}-${activeTab?.id ?? "none"}`}
            snap={snap}
            blockedCount={blockedCount}
            isActive={isActive}
            wallpaperEnabled={wallpaperEnabled}
            onRefresh={onRefresh}
          />
        ) : !HAS_TAURI || !snap ? (
          /* Browser-only fallback: nothing native to embed in dev preview. */
          <div className="flex flex-1 items-center justify-center p-8">
            <div className="max-w-sm text-center">
              <div
                className="mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] border border-[var(--stroke)] bg-[var(--glass-quiet)]"
                aria-hidden="true"
              >
                <SplitSquareHorizontal size={18} className="text-[var(--text-muted)]" />
              </div>
              <h2 className="mt-3 text-[13px] font-medium text-[var(--text-secondary)]">Parikaram Browser</h2>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                Run <span className="mono">npm run tauri dev</span> to embed the native WebView engine.
              </p>
              <button
                onClick={() => invoke("create_tab", { url: null, pinned: false }).then(onRefresh).catch(console.error)}
                className="btn-soft mt-3"
              >
                Open start canvas
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1" />
        )}

        {/* ── Split pane header — only visible while native panes are hidden ── */}
        {snap?.split_tab_id && !startSurface && (
          <div className="animate-fade pointer-events-none absolute inset-x-2 top-2 z-10 flex items-center gap-2 rounded-[12px] border border-[var(--stroke)] bg-[var(--glass-strong)] px-3 py-1.5 backdrop-blur-xl">
            {activeTab && (
              <span className="mono truncate text-[10.5px] text-[var(--text-primary)]">{getHost(activeTab.url)}</span>
            )}
            <span aria-hidden="true" className="h-3 w-px bg-[var(--stroke)]" />
            {splitTab && (
              <span className="mono truncate text-[10.5px] text-[var(--text-muted)]">{getHost(splitTab.url)}</span>
            )}
            <button
              onClick={() => invoke("set_split_tabs", { secondaryTabId: null }).then(onRefresh).catch(console.error)}
              aria-label="Close split view"
              className="pointer-events-auto ml-auto flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
            >
              <X size={11} />
            </button>
          </div>
        )}

        {/* ── Floating URL pill ── */}
        {activeTab && !startSurface && (
          <div className="mono pointer-events-none absolute bottom-3 left-1/2 z-10 max-w-md -translate-x-1/2 truncate rounded-full border border-[var(--stroke)] bg-[var(--glass-strong)] px-3 py-1 text-[10px] text-[var(--text-secondary)] backdrop-blur-md">
            {getHost(activeTab.url)}
          </div>
        )}

        {/* ── Loading shimmer ── */}
        {activeTab?.is_loading && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] overflow-hidden bg-transparent">
            <div
              className="loading-sweep h-full w-1/3 rounded-full"
              style={{ background: "linear-gradient(90deg, transparent, var(--accent), transparent)" }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
