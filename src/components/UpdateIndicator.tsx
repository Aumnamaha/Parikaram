import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ArrowUpCircle, Download, ExternalLink, LoaderCircle, RefreshCw } from "lucide-react";
import {
  checkForUpdates,
  formatDate,
  installSignedUpdate,
  openExternalUrl,
  RELEASES_PAGE,
  topBarUpdateVisibility,
  useUpdaterState,
} from "../lib/updater";

/**
 * TopBar update indicator (v0.3.24+): renders NOTHING while the app is
 * up-to-date, checking, or idle so the TopBar keeps exactly one
 * download-shaped button (the Browser Downloads tray). Only when a newer
 * release exists — or an update is actively installing — does it render a
 * distinct accented pill with an UPWARD-arrow upgrade icon (never a plain
 * downward arrow, which users confuse with file downloads).
 *
 * All state lives in the shared `src/lib/updater.ts` store so the Settings
 * "Updates & Version" section stays in sync.
 */
export function UpdateIndicator({
  open: controlledOpen,
  onOpenChange,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = onOpenChange ?? setLocalOpen;
  const { update, signedVersion, installing, installError } = useUpdaterState();
  const [popoverPosition, setPopoverPosition] = useState<CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const available = update.kind === "available";
  const checking = update.kind === "checking";
  const visible = topBarUpdateVisibility(update, installing);

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!buttonRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("keydown", dismissEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("keydown", dismissEscape);
    };
  }, [open, setOpen]);

  // Declutter rule: hidden entirely unless an update is available/installing.
  if (visible === "hidden" && !open) return null;

  const versionLabel = available
    ? update.release.tag_name.replace(/^v/i, "")
    : signedVersion ?? (update.kind === "current" ? update.latest : "");

  return (
    <span className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={(event) => {
          const nextOpen = !open;
          if (nextOpen) {
            const anchor = event.currentTarget.getBoundingClientRect();
            setPopoverPosition({
              position: "fixed",
              top: Math.max(anchor.bottom + 8, 48),
              right: Math.max(window.innerWidth - anchor.right, 12),
              zIndex: 60,
            });
          }
          setOpen(nextOpen);
        }}
        aria-label={"App update available: " + versionLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={"App Update Available — v" + versionLabel}
        className={
          "flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[10.5px] font-medium transition-colors " + (
            open
              ? "border-emerald-400/40 bg-emerald-500/20 text-emerald-200"
              : "border-emerald-500/25 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
          )
        }
      >
        {installing ? (
          <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
        ) : (
          <ArrowUpCircle size={13} aria-hidden="true" />
        )}
        <span>{installing ? "Updating…" : "Update v" + versionLabel}</span>
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
        />
      </button>

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Software updates"
          style={popoverPosition}
          className="glass animate-rise w-[320px] max-w-[calc(100vw-24px)] bg-[var(--glass-strong)] p-3.5 shadow-xl"
        >
          <div className="flex items-start gap-2.5">
            <span className={"mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg " + (
              available ? "bg-emerald-500/15 text-emerald-400" : "bg-[var(--glass-quiet)] text-[var(--text-secondary)]"
            )}>
              {checking ? <LoaderCircle size={14} className="animate-spin" /> : available ? <ArrowUpCircle size={14} /> : <ArrowUpCircle size={14} />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-medium">
                {checking ? "Checking for updates" : available ? "A new version is ready" : update.kind === "error" ? "Couldn’t check for updates" : "You’re up to date"}
              </div>
              <div className="mt-1 text-[10px] leading-relaxed text-[var(--text-secondary)]">
                {checking && "Looking for the latest Parikaram release on GitHub…"}
                {update.kind === "available" && "Parikaram " + update.release.tag_name.replace(/^v/i, "") + " · Released " + formatDate(update.release.published_at)}
                {update.kind === "current" && "Version " + update.current + " is installed. Latest release: " + update.latest + "."}
                {update.kind === "error" && update.message}
              </div>
            </div>
          </div>

          {update.kind === "available" && (
            <>
              {signedVersion ? (
                <>
                  <button
                    type="button"
                    onClick={() => void installSignedUpdate()}
                    disabled={installing}
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500/15 px-3 py-2 text-[10.5px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-60"
                  >
                    {installing ? <LoaderCircle size={13} className="animate-spin" /> : <ArrowUpCircle size={13} />}
                    {installing ? "Installing update…" : "Install & Restart (v" + signedVersion + ")"}
                  </button>
                  {installError && (
                    <p className="mt-1.5 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-[9.5px] leading-relaxed text-rose-300">
                      {installError}
                    </p>
                  )}
                  <p className="mt-1.5 text-[9.5px] leading-relaxed text-[var(--text-muted)]">
                    Signed update: downloads and verifies in-app, then restarts Parikaram.
                  </p>
                </>
              ) : update.asset ? (
                <>
                  <button
                    type="button"
                    onClick={() => openExternalUrl(update.asset!.browser_download_url)}
                    className="mt-3 flex w-full items-center justify-between rounded-lg bg-emerald-500/15 px-3 py-2 text-left text-[10.5px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Download size={13} />
                      <span className="truncate">{update.asset.name}</span>
                    </span>
                    <ExternalLink size={12} className="ml-2 shrink-0" />
                  </button>
                  <p className="mt-1.5 text-[9.5px] leading-relaxed text-[var(--text-muted)]">
                    Download the installer, then open it to install the update.
                  </p>
                </>
              ) : (
                <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-[10px] leading-relaxed text-amber-200">
                  No installer was found for this device. Open the release page to choose one.
                </p>
              )}
              {update.release.body && (
                <p className="mt-2 max-h-20 overflow-y-auto whitespace-pre-line text-[9.5px] leading-relaxed text-[var(--text-muted)]">
                  {update.release.body.trim().slice(0, 500)}
                </p>
              )}
            </>
          )}

          <div className="mt-3 flex items-center justify-between border-t border-[var(--stroke-soft)] pt-2.5">
            <button
              type="button"
              onClick={() => void checkForUpdates()}
              disabled={checking}
              className="flex items-center gap-1.5 text-[9.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RefreshCw size={11} className={checking ? "animate-spin" : ""} />
              Check again
            </button>
            <button
              type="button"
              onClick={() =>
                openExternalUrl(update.kind === "available" ? update.release.html_url : RELEASES_PAGE)
              }
              className="flex items-center gap-1 text-[9.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              GitHub Releases <ExternalLink size={10} />
            </button>
          </div>
        </div>
      )}
    </span>
  );
}