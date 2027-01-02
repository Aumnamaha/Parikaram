import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowUpCircle, Download, ExternalLink, LoaderCircle, RefreshCw, X } from "lucide-react";
import { HAS_TAURI } from "../lib/tauri";
import {
  APP_VERSION,
  checkForUpdates,
  formatDate,
  installSignedUpdate,
  openExternalUrl,
  RELEASES_PAGE,
  useUpdaterState,
} from "../lib/updater";

/* ─────────────────────────────────────────────────────────────────────────
   SettingsModal — glassmorphic settings overlay (v0.3.24+). Currently hosts
   the "Updates & Version" section: running version, live update-check
   status, a manual "Check for Updates" button, and 1-click install /
   download actions. State is shared with the TopBar update pill via the
   src/lib/updater.ts store. Hides native child webviews while open so
   WebView2 never occludes it (same pattern as AboutModal).
   ───────────────────────────────────────────────────────────────────────── */

export function SettingsModal({ onClose }: { onClose: () => void }) {
  // Keep native webviews out of the way while this overlay is mounted.
  useEffect(() => {
    if (!HAS_TAURI) return;
    invoke("set_overlay_hidden", { hidden: true }).catch(console.error);
    return () => {
      invoke("set_overlay_hidden", { hidden: false }).catch(console.error);
    };
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onClose]);

  const { update, signedVersion, installing, installError } = useUpdaterState();
  const [currentVersion, setCurrentVersion] = useState<string>(APP_VERSION);

  // Running app version, fetched dynamically (native backend first).
  useEffect(() => {
    if (!HAS_TAURI) return;
    let disposed = false;
    void import("@tauri-apps/api/app")
      .then((m) => m.getVersion())
      .then((version) => {
        if (!disposed && version) setCurrentVersion(version);
      })
      .catch(() => {
        if (disposed) return;
        // Fall back to the Rust-reported version when the JS API is absent.
        invoke<{ version: string }>("get_app_info")
          .then((info) => {
            if (!disposed && info?.version) setCurrentVersion(info.version);
          })
          .catch((error) => console.error("Failed to resolve app version:", error));
      });
    return () => {
      disposed = true;
    };
  }, []);

  const checking = update.kind === "checking";
  const available = update.kind === "available";
  const updateVersion = available
    ? update.release.tag_name.replace(/^v/i, "")
    : signedVersion ?? (update.kind === "current" ? update.latest : "");

  const statusText = checking
    ? "Checking…"
    : update.kind === "available"
      ? "Update available: v" + updateVersion
      : update.kind === "current"
        ? "Up to date (v" + update.current + ")"
        : update.kind === "error"
          ? update.message
          : "Idle";

  return (
    <div
      className="animate-fade fixed inset-0 z-[80] flex items-center justify-center bg-black/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={onClose}
      style={{ WebkitAppRegion: "no-drag" } as CSSProperties}
    >
      <div
        className="glass relative mx-4 flex max-h-[86vh] w-full max-w-[480px] flex-col overflow-y-auto rounded-[18px] border border-white/10 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close settings"
          className="icon-btn absolute right-3.5 top-3.5 h-7 min-w-7"
        >
          <X size={14} />
        </button>

        <h2 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">Settings</h2>

        {/* Updates & Version */}
        <div className="mt-4 rounded-[12px] border border-[var(--stroke-soft)] bg-[var(--glass-quiet)] p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[12px] font-semibold text-[var(--text-primary)]">Updates &amp; Version</div>
              <div className="mt-0.5 text-[10.5px] text-[var(--text-secondary)]">
                Parikaram checks GitHub Releases automatically on launch.
              </div>
            </div>
            <span className="mono shrink-0 rounded-full border border-[var(--stroke)] bg-[var(--glass-hover)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
              v{currentVersion}
            </span>
          </div>

          <div className="mt-3 flex items-center gap-2 text-[10.5px] text-[var(--text-secondary)]" role="status">
            {checking && <LoaderCircle size={12} className="animate-spin" aria-hidden="true" />}
            {available && <ArrowUpCircle size={12} className="text-emerald-400" aria-hidden="true" />}
            <span className={update.kind === "error" ? "text-rose-300" : available ? "text-emerald-300" : ""}>
              {statusText}
            </span>
            {available && update.kind === "available" && update.release.published_at && (
              <span className="text-[var(--text-muted)]">· Released {formatDate(update.release.published_at)}</span>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void checkForUpdates()}
              disabled={checking}
              className="flex items-center gap-1.5 rounded-[10px] border border-[var(--stroke)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RefreshCw size={12} className={checking ? "animate-spin" : ""} />
              Check for Updates
            </button>
            {available &&
              (signedVersion ? (
                <button
                  type="button"
                  onClick={() => void installSignedUpdate()}
                  disabled={installing}
                  className="flex items-center gap-1.5 rounded-[10px] bg-emerald-500/15 px-3 py-1.5 text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-60"
                >
                  {installing ? <LoaderCircle size={12} className="animate-spin" /> : <ArrowUpCircle size={12} />}
                  {installing ? "Installing update…" : "Install & Restart (v" + signedVersion + ")"}
                </button>
              ) : update.asset ? (
                <button
                  type="button"
                  onClick={() => openExternalUrl(update.asset!.browser_download_url)}
                  className="flex items-center gap-1.5 rounded-[10px] bg-emerald-500/15 px-3 py-1.5 text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20"
                >
                  <Download size={12} />
                  Download Update
                </button>
              ) : null)}
            <button
              type="button"
              onClick={() =>
                openExternalUrl(update.kind === "available" ? update.release.html_url : RELEASES_PAGE)
              }
              className="flex items-center gap-1 text-[10px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-secondary)]"
            >
              GitHub Releases <ExternalLink size={10} />
            </button>
          </div>

          {installError && (
            <p className="mt-2 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-[9.5px] leading-relaxed text-rose-300">
              {installError}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}