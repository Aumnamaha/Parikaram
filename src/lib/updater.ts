import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { HAS_TAURI } from "./tauri";

/**
 * Shared app-update state for the TopBar update pill (UpdateIndicator.tsx)
 * and the Settings "Updates & Version" section (SettingsModal.tsx). Both
 * surfaces read the same singleton store, so a check started from Settings
 * lights up the TopBar pill (and vice-versa) without prop drilling.
 */

export const APP_VERSION = "0.3.3";

export type ReleaseAsset = { name: string; browser_download_url: string };
export type Release = {
  tag_name: string;
  body?: string;
  html_url: string;
  published_at?: string;
  assets: ReleaseAsset[];
};
export type AppInfo = { version: string; target_os: string; arch: string };
export type UpdateState =
  | { kind: "checking" }
  | { kind: "available"; current: string; release: Release; asset?: ReleaseAsset }
  | { kind: "current"; current: string; latest: string }
  | { kind: "error"; message: string };

export const RELEASE_API = "https://api.github.com/repos/Aumnamaha/Parikaram/releases/latest";
export const RELEASES_PAGE = "https://github.com/Aumnamaha/Parikaram/releases/latest";

/** Shape returned by the Rust `check_github_release_update` command. */
export type GithubReleaseCheck = {
  tagName: string;
  latestVersion: string;
  currentVersion: string;
  updateAvailable: boolean;
  htmlUrl: string;
  publishedAt?: string | null;
  assets: { name: string; browserDownloadUrl: string }[];
};

/** Minimal surface of a signed `tauri-plugin-updater` Update object. */
export type SignedUpdateHandle = { version: string; downloadAndInstall: () => Promise<void> };

export function versionNumbers(version: string): number[] {
  const match = version.match(/v?(\d+)\.(\d+)\.(\d+)/i);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
}

export function isNewer(latest: string, current: string): boolean {
  const a = versionNumbers(latest);
  const b = versionNumbers(current);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index];
  }
  return false;
}

export function matchInstaller(release: Release, appInfo: AppInfo): ReleaseAsset | undefined {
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

export function formatDate(value?: string): string {
  if (!value) return "Recently";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Recently"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

/**
 * TopBar visibility rule: the updater icon must never sit next to the
 * Browser Downloads tray looking like a second download button. It renders
 * only while a newer release exists or an update is actively installing.
 */
export type TopBarUpdateVisibility = "hidden" | "pill";
export function topBarUpdateVisibility(update: UpdateState, installing: boolean): TopBarUpdateVisibility {
  if (installing) return "pill";
  return update.kind === "available" ? "pill" : "hidden";
}

export type UpdaterState = {
  update: UpdateState;
  signedVersion: string | null;
  installing: boolean;
  installError: string | null;
};

let state: UpdaterState = {
  update: { kind: "checking" },
  signedVersion: null,
  installing: false,
  installError: null,
};
const listeners = new Set<() => void>();

function setState(patch: Partial<UpdaterState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

export function getUpdaterState(): UpdaterState {
  return state;
}

const appInfoRef: { current: AppInfo } = {
  current: {
    version: APP_VERSION,
    target_os: typeof navigator !== "undefined" && navigator.userAgent.toLowerCase().includes("win")
      ? "windows"
      : typeof navigator !== "undefined" && navigator.userAgent.toLowerCase().includes("mac")
        ? "macos"
        : "linux",
    arch: "",
  },
};

let signedRef: SignedUpdateHandle | null = null;

async function probeSignedUpdate(): Promise<void> {
  if (!HAS_TAURI) return;
  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const found = await check();
    if (found) {
      signedRef = found as unknown as SignedUpdateHandle;
      setState({ signedVersion: found.version });
    }
  } catch {
    // No signed latest.json for this release: keep the unsigned GitHub
    // asset fallback as the install path.
    signedRef = null;
    setState({ signedVersion: null });
  }
}

export async function checkForUpdates(): Promise<void> {
  setState({ update: { kind: "checking" } });
  let details = appInfoRef.current;
  try {
    details = await invoke<AppInfo>("get_app_info");
    appInfoRef.current = details;
  } catch {
    // Browser previews use the bundled version and user-agent platform.
  }
  // Probe the signed updater endpoint independently; a missing signed
  // latest.json simply leaves the unsigned GitHub fallback in charge.
  void probeSignedUpdate();
  try {
    // Primary: the Rust command sends a proper User-Agent (GitHub rejects
    // the default reqwest/webview UA with 403) and parses the payload.
    let release: Release | null = null;
    if (HAS_TAURI) {
      try {
        const check = await invoke<GithubReleaseCheck>("check_github_release_update");
        release = {
          tag_name: check.tagName,
          html_url: check.htmlUrl,
          published_at: check.publishedAt ?? undefined,
          assets: check.assets.map((a) => ({
            name: a.name,
            browser_download_url: a.browserDownloadUrl,
          })),
        };
      } catch {
        release = null; // fall through to the direct fetch below
      }
    }
    if (!release) {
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
      release = (await response.json()) as Release;
    }
    if (!release.tag_name || !Array.isArray(release.assets)) {
      throw new Error("GitHub returned invalid release information. Open Releases to check manually.");
    }
    const current = details.version || APP_VERSION;
    if (!isNewer(release.tag_name, current)) {
      setState({ update: { kind: "current", current, latest: release.tag_name.replace(/^v/i, "") } });
    } else {
      setState({
        update: { kind: "available", current, release, asset: matchInstaller(release, details) },
      });
    }
  } catch (error) {
    setState({
      update: {
        kind: "error",
        message: error instanceof Error ? error.message : "Could not check GitHub Releases.",
      },
    });
  }
}

export async function installSignedUpdate(): Promise<void> {
  const pending = signedRef;
  if (!pending || state.installing) return;
  setState({ installing: true, installError: null });
  try {
    await pending.downloadAndInstall();
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  } catch (error) {
    setState({
      installing: false,
      installError: typeof error === "string" ? error : error instanceof Error ? error.message : "Update installation failed.",
    });
  }
}

// The main shell window denies native popups, so target="_blank" links go
// nowhere. Hand the URL to the backend, which opens it in the system browser.
export function openExternalUrl(url: string): void {
  if (!HAS_TAURI) {
    window.open(url, "_blank", "noreferrer");
    return;
  }
  invoke("open_external_url", { url }).catch((error) => console.error("Failed to open URL:", error));
}

let autoCheckStarted = false;
function startAutoCheckOnce(): void {
  if (autoCheckStarted) return;
  autoCheckStarted = true;
  // Silent background check on first mount, then every 6 hours.
  window.setTimeout(() => void checkForUpdates(), 0);
  window.setInterval(() => void checkForUpdates(), 6 * 60 * 60 * 1000);
}

export function subscribeUpdater(listener: () => void): () => void {
  listeners.add(listener);
  startAutoCheckOnce();
  return () => {
    listeners.delete(listener);
  };
}

export function useUpdaterState(): UpdaterState {
  return useSyncExternalStore(subscribeUpdater, getUpdaterState);
}