import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Download, ExternalLink, LoaderCircle, RefreshCw, Sparkles } from "lucide-react";
import { HAS_TAURI } from "../lib/tauri";
const APP_VERSION = "0.3.3";

type ReleaseAsset = { name: string; browser_download_url: string };
type Release = {
  tag_name: string;
  body?: string;
  html_url: string;
  published_at?: string;
  assets: ReleaseAsset[];
};
type AppInfo = { version: string; target_os: string; arch: string };
type UpdateState =
  | { kind: "checking" }
  | { kind: "available"; current: string; release: Release; asset?: ReleaseAsset }
  | { kind: "current"; current: string; latest: string }
  | { kind: "error"; message: string };

const RELEASE_API = "https://api.github.com/repos/Aumnamaha/Parikaram/releases/latest";
const RELEASES_PAGE = "https://github.com/Aumnamaha/Parikaram/releases/latest";

function versionNumbers(version: string): number[] {
  const match = version.match(/v?(\d+)\.(\d+)\.(\d+)/i);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
}

function isNewer(latest: string, current: string): boolean {
  const a = versionNumbers(latest);
  const b = versionNumbers(current);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index];
  }
  return false;
}

function matchInstaller(release: Release, appInfo: AppInfo): ReleaseAsset | undefined {
  const target = appInfo.target_os.toLowerCase();
  const arch = appInfo.arch.toLowerCase();
  const extensions = target === "windows" ? [".exe", ".msi"] : target === "macos" ? [".dmg"] : [".appimage", ".deb"];
  const candidates = release.assets.filter((asset) =>
    extensions.some((extension) => asset.name.toLowerCase().endsWith(extension)),
  );
  const aliases = arch.includes("aarch64") || arch.includes("arm64")
    ? ["aarch64", "arm64"]
    : arch.includes("x86_64") || arch.includes("amd64")
      ? ["x64", "x86_64", "amd64"]
      : [];
  const exact = candidates.find((asset) => aliases.some((alias) => asset.name.toLowerCase().includes(alias)));
  const preferred = target === "windows"
    ? candidates.find((asset) => asset.name.toLowerCase().endsWith(".exe"))
    : target === "linux"
      ? candidates.find((asset) => asset.name.toLowerCase().endsWith(".appimage"))
      : undefined;
  return exact ?? preferred ?? candidates[0];
}

function formatDate(value?: string): string {
  if (!value) return "Recently";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Recently"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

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
  const [update, setUpdate] = useState<UpdateState>({ kind: "checking" });
  const [popoverPosition, setPopoverPosition] = useState<CSSProperties>({});
  const appInfoRef = useRef<AppInfo>({
    version: APP_VERSION,
    target_os: navigator.userAgent.toLowerCase().includes("win")
      ? "windows"
      : navigator.userAgent.toLowerCase().includes("mac")
        ? "macos"
        : "linux",
    arch: "",
  });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const checkForUpdates = useCallback(async () => {
    setUpdate({ kind: "checking" });
    let details = appInfoRef.current;
    try {
      details = await invoke<AppInfo>("get_app_info");
      appInfoRef.current = details;
    } catch {
      // Browser previews use the bundled version and user-agent platform.
    }
    try {
      const response = await fetch(RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store",
      });
      if (!response.ok) {
        if (response.status === 403 || response.status === 429) {
          throw new Error("GitHub is rate-limiting release checks. Try again later or open Releases.");
        }
        throw new Error("GitHub returned " + response.status + ". Try again later or open Releases.");
      }
      const release = await response.json() as Release;
      if (!release.tag_name || !Array.isArray(release.assets)) {
        throw new Error("GitHub returned invalid release information. Open Releases to check manually.");
      }
      const current = details.version || APP_VERSION;
      if (!isNewer(release.tag_name, current)) {
        setUpdate({ kind: "current", current, latest: release.tag_name.replace(/^v/i, "") });
      } else {
        setUpdate({ kind: "available", current, release, asset: matchInstaller(release, details) });
      }
    } catch (error) {
      setUpdate({
        kind: "error",
        message: error instanceof Error ? error.message : "Could not check GitHub Releases.",
      });
    }
  }, []);

  useEffect(() => {
    const initialCheck = window.setTimeout(() => void checkForUpdates(), 0);
    const interval = window.setInterval(() => void checkForUpdates(), 6 * 60 * 60 * 1000);
    return () => {
      window.clearTimeout(initialCheck);
      window.clearInterval(interval);
    };
  }, [checkForUpdates]);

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

  // The main shell window denies native popups, so target="_blank" links go
  // nowhere. Hand the URL to the backend, which opens it in the system browser.
  const openExternal = (url: string) => {
    if (!HAS_TAURI) {
      window.open(url, "_blank", "noreferrer");
      return;
    }
    invoke("open_external_url", { url }).catch((error) => console.error("Failed to open URL:", error));
  };

  const available = update.kind === "available";
  const checking = update.kind === "checking";
  const buttonLabel = checking
    ? "Checking for updates"
    : available
      ? "Update available: " + update.release.tag_name.replace(/^v/i, "")
      : "Check for updates";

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
        aria-label={buttonLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={buttonLabel}
        className={"relative flex h-8 w-8 items-center justify-center rounded-lg border transition-colors " + (
          open || available
            ? "border-white/10 bg-white/[0.08] text-[var(--text-primary)]"
            : "border-transparent text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
        )}
      >
        {checking ? <LoaderCircle size={14} className="animate-spin" /> : available ? <Sparkles size={14} /> : <Download size={14} />}
        {available && <span aria-hidden="true" className="absolute right-[5px] top-[5px] h-1.5 w-1.5 rounded-full bg-emerald-400 ring-2 ring-[var(--chrome)]" />}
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
              {checking ? <LoaderCircle size={14} className="animate-spin" /> : available ? <Sparkles size={14} /> : <Download size={14} />}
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
              {update.asset ? (
                <>
                  <button
                    type="button"
                    onClick={() => openExternal(update.asset!.browser_download_url)}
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
                openExternal(update.kind === "available" ? update.release.html_url : RELEASES_PAGE)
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
