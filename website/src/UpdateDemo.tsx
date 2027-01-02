import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Command,
  ExternalLink,
  Github,
  Globe2,
  LoaderCircle,
  LockKeyhole,
  Monitor,
  MoreHorizontal,
  RotateCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import "./update-demo.css";

type Os = "Windows" | "macOS" | "Linux";
type OsChoice = "Auto" | Os;
type ReleaseAsset = { name: string; browser_download_url: string; size?: number };
type Release = {
  tag_name: string;
  name?: string;
  html_url?: string;
  published_at?: string;
  assets: ReleaseAsset[];
};
type ReleaseSource = "github" | "fallback" | "simulated";
type Phase = "checking" | "ready" | "downloading" | "installed";

const OWNER = "Aumnamaha";
const REPO = "Parikaram";
const CURRENT_VERSION = "0.3.3";
const RELEASES_API = `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${OWNER}/${REPO}/releases/latest`;

const FALLBACK_RELEASE: Release = {
  tag_name: "v0.3.4",
  name: "Parikaram 0.3.4",
  html_url: RELEASES_PAGE,
  published_at: "2026-12-15T00:00:00Z",
  assets: [
    { name: "Parikaram_0.3.4_x64-setup.exe", browser_download_url: RELEASES_PAGE },
    { name: "Parikaram_0.3.4_x64_en-US.msi", browser_download_url: RELEASES_PAGE },
    { name: "Parikaram_0.3.4_aarch64.dmg", browser_download_url: RELEASES_PAGE },
    { name: "Parikaram_0.3.4_amd64.AppImage", browser_download_url: RELEASES_PAGE },
    { name: "Parikaram_0.3.4_amd64.deb", browser_download_url: RELEASES_PAGE },
  ],
};

function detectOs(): Os {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || "";
  const ua = `${platform} ${navigator.userAgent}`.toLowerCase();
  if (/mac|iphone|ipad/.test(ua)) return "macOS";
  if (/win/.test(ua)) return "Windows";
  return "Linux";
}

function versionParts(version: string): number[] {
  return version.replace(/^v/i, "").split(/[.+-]/).slice(0, 3).map((part) => Number.parseInt(part, 10) || 0);
}

function isNewer(candidate: string, installed: string): boolean {
  const a = versionParts(candidate);
  const b = versionParts(installed);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

function displayVersion(tag: string): string {
  return tag.replace(/^v/i, "");
}

function osAssets(os: Os): string[] {
  if (os === "Windows") return [".exe", ".msi"];
  if (os === "macOS") return [".dmg"];
  return [".appimage", ".deb"];
}

function matchAsset(release: Release, os: Os): ReleaseAsset | undefined {
  const extensions = osAssets(os);
  const matches = release.assets.filter((asset) => extensions.some((ext) => asset.name.toLowerCase().endsWith(ext)));
  if (os === "Windows") return matches.find((asset) => asset.name.toLowerCase().endsWith(".exe")) ?? matches[0];
  if (os === "Linux") return matches.find((asset) => asset.name.toLowerCase().endsWith(".appimage")) ?? matches[0];
  return matches[0];
}

function simulatedRelease(base: Release, os: Os, installedVersion: string): Release {
  const v = versionParts(base.tag_name);
  let next = [v[0], v[1], v[2] + 1];
  if (!isNewer(`v${next.join(".")}`, installedVersion)) {
    const installed = versionParts(installedVersion);
    next = [installed[0], installed[1], installed[2] + 1];
  }
  const nextVersion = next.join(".");
  const extension = osAssets(os)[0];
  const suffix = os === "Windows" ? "x64-setup" : os === "macOS" ? "aarch64" : "amd64";
  return {
    ...base,
    tag_name: `v${nextVersion}`,
    name: `Parikaram ${nextVersion} · simulated preview`,
    assets: [{ name: `Parikaram_${nextVersion}_${suffix}${extension}`, browser_download_url: RELEASES_PAGE }],
  };
}

function formatBytes(bytes?: number): string {
  if (!bytes) return "Installer ready";
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1_000))} KB`;
}

export function UpdateDemo() {
  const [osChoice, setOsChoice] = useState<OsChoice>("Auto");
  const [detectedOs] = useState<Os>(detectOs);
  const os = osChoice === "Auto" ? detectedOs : osChoice;
  const [version, setVersion] = useState(CURRENT_VERSION);
  const [release, setRelease] = useState<Release | null>(null);
  const [source, setSource] = useState<ReleaseSource>("github");
  const [phase, setPhase] = useState<Phase>("checking");
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [checking, setChecking] = useState(false);
  const asset = useMemo(() => release ? matchAsset(release, os) : undefined, [release, os]);
  const hasUpdate = Boolean(release && isNewer(release.tag_name, version));

  const checkForUpdates = useCallback(async (simulate = false, signal?: AbortSignal) => {
    setChecking(true);
    setPhase("checking");
    setMessage("");
    let found: Release;
    let foundSource: ReleaseSource = "github";
    try {
      const response = await fetch(RELEASES_API, {
        headers: { Accept: "application/vnd.github+json" },
        signal,
      });
      if (!response.ok) throw new Error(response.status === 403 || response.status === 429 ? "rate-limited" : `GitHub returned ${response.status}`);
      const json = await response.json() as Release;
      if (!json.tag_name || !Array.isArray(json.assets)) throw new Error("invalid-release");
      found = json;
    } catch (error) {
      if (signal?.aborted) return;
      found = FALLBACK_RELEASE;
      foundSource = "fallback";
      const reason = error instanceof Error && error.message === "rate-limited"
        ? "GitHub is rate-limiting requests. Showing sample release data."
        : "GitHub Releases is unavailable. Showing sample release data.";
      setMessage(reason);
    }

    if (simulate) {
      const wasFallback = foundSource === "fallback";
      found = simulatedRelease(found, os, version);
      foundSource = "simulated";
      setMessage(wasFallback
        ? "Simulated preview from sample release data · no files are downloaded."
        : "Simulated preview · no files are downloaded from GitHub.");
    }
    if (signal?.aborted) return;
    setRelease(found);
    setSource(foundSource);
    setPhase("ready");
    setChecking(false);
  }, [os, version]);

  useEffect(() => {
    document.title = "Update preview · Parikaram";
    return () => { document.title = "Parikaram — a browser and work environment for you and your agents"; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const initialCheck = window.setTimeout(() => {
      void checkForUpdates(false, controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(initialCheck);
      controller.abort();
    };
  }, [checkForUpdates]);

  const beginUpdate = () => {
    if (!hasUpdate || !asset) return;
    setPhase("downloading");
    setProgress(0);
    const startedAt = Date.now();
    const interval = window.setInterval(() => {
      const next = Math.min(100, Math.round(((Date.now() - startedAt) / 2400) * 100));
      setProgress(next);
      if (next >= 100) {
        window.clearInterval(interval);
        setPhase("installed");
      }
    }, 45);
  };

  const relaunch = () => {
    if (!release) return;
    setVersion(displayVersion(release.tag_name));
    setPhase("ready");
    setProgress(0);
    setMessage("You’re up to date.");
  };

  const closeUpdate = () => setMessage("Update postponed. You can check again anytime.");

  const date = release?.published_at
    ? new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(release.published_at))
    : "Just now";

  return (
    <main className="update-demo">
      <header className="demo-header">
        <a className="demo-brand" href="/" aria-label="Parikaram home">
          <span className="brand-glyph"><Sparkles size={16} strokeWidth={2.3} /></span>
          <span>parikaram</span>
          <span className="brand-divider" />
          <span className="brand-caption">Release preview</span>
        </a>
        <a className="github-link" href={RELEASES_PAGE} target="_blank" rel="noreferrer">
          <Github size={15} /> <span>GitHub Releases</span> <ExternalLink size={13} />
        </a>
      </header>

      <section className="demo-stage">
        <div className="stage-copy">
          <div className="eyebrow"><span className="live-dot" /> UPDATE SYSTEM PREVIEW</div>
          <h1>Your browser,<br /><span>always up to date.</span></h1>
          <p>See how Parikaram finds the right release for your device and makes updating feel effortless.</p>
          <div className="platform-control" role="group" aria-label="Choose operating system">
            {(["Auto", "Windows", "macOS", "Linux"] as const).map((choice) => (
              <button
                className={`platform-option ${osChoice === choice ? "selected" : ""}`}
                key={choice}
                onClick={() => setOsChoice(choice)}
                aria-pressed={osChoice === choice}
              >
                {choice === "Auto" ? <Sparkles size={13} /> : <Monitor size={13} />}
                {choice}
                {choice === "Auto" && <span className="auto-os">{detectedOs}</span>}
              </button>
            ))}
          </div>
          <div className="release-controls">
            <button className="simulate-button" onClick={() => void checkForUpdates(true)} disabled={checking}>
              {checking ? <LoaderCircle className="spin" size={15} /> : <RotateCw size={15} />}
              {checking ? "Checking releases…" : "Simulate new release"}
            </button>
            <span className="control-note"><LockKeyhole size={12} /> Preview only · nothing installs</span>
          </div>
        </div>

        <div className="browser-scene">
          <div className="scene-glow" />
          <section className="browser-window" aria-label="Interactive Parikaram browser preview">
            <div className="browser-chrome">
              <div className="window-controls" aria-hidden="true"><i /><i /><i /></div>
              <div className="browser-tab"><span className="tab-mark"><Sparkles size={11} /></span><span>Welcome to Parikaram</span><X size={12} /></div>
              <button className="new-tab" aria-label="New tab">+</button>
              <div className="chrome-spacer" />
              <div className="version-pill"><span className="version-dot" /> v{version}</div>
              <button className="chrome-menu" aria-label="Browser menu"><MoreHorizontal size={18} /></button>
            </div>
            <div className="browser-toolbar">
              <button aria-label="Back"><ArrowLeft size={15} /></button>
              <button aria-label="Forward"><ArrowRight size={15} /></button>
              <button aria-label="Reload"><RotateCw size={14} /></button>
              <div className="address-bar"><LockKeyhole size={12} /><span>parikaram.app/welcome</span><ChevronDown size={12} /></div>
              <button className="toolbar-shield" aria-label="Privacy protection"><ShieldCheck size={15} /></button>
              <button aria-label="Browser settings"><MoreHorizontal size={17} /></button>
            </div>
            <div className="browser-content">
              <div className="welcome-content">
                <div className="welcome-mark"><Sparkles size={19} /></div>
                <span className="welcome-eyebrow">A CALMER WAY TO BROWSE</span>
                <h2>Welcome back.</h2>
                <p>Your tabs, thoughts, and next big idea<br />are right where you left them.</p>
                <div className="quick-search"><Globe2 size={16} /><span>Search the web or enter a URL</span><span className="shortcut"><Command size={10} /> K</span></div>
                <div className="welcome-footer"><ShieldCheck size={13} /><span>Private by default</span><span className="footer-separator">·</span><span>Made for your focus</span></div>
              </div>

              {phase === "checking" && (
                <div className="update-toast checking-toast" role="status"><LoaderCircle className="spin" size={16} /><span>Checking for updates…</span></div>
              )}

              {hasUpdate && phase === "ready" && (
                <div className="update-card" role="dialog" aria-labelledby="update-title">
                  <button className="dismiss-update" onClick={closeUpdate} aria-label="Remind me later"><X size={15} /></button>
                  <div className="update-icon"><ArrowDownToLine size={20} /></div>
                  <div className="update-kicker"><span className="update-kicker-dot" /> UPDATE AVAILABLE</div>
                  <h3 id="update-title">A fresh start awaits.</h3>
                  <p className="update-description">Parikaram <strong>{displayVersion(release!.tag_name)}</strong> is ready for your {os} device.</p>
                  <div className="asset-row">
                    <div className="asset-file"><span className="file-extension">{asset?.name.split(".").pop()?.toUpperCase()}</span><div><strong>{asset?.name ?? "No installer found"}</strong><small>{formatBytes(asset?.size)} <span>·</span> {os} installer</small></div></div>
                    <Check size={15} className="asset-check" />
                  </div>
                  <div className="update-meta"><span>Released {date}</span><span className="meta-divider">·</span><span>{source === "github" ? "Verified release" : source === "fallback" ? "Sample release" : "Simulated"}</span></div>
                  <button className="update-now" onClick={beginUpdate} disabled={!asset}>
                    <ArrowDownToLine size={15} /> Update now <span>→</span>
                  </button>
                  <button className="later-button" onClick={closeUpdate}>Remind me later</button>
                </div>
              )}

              {phase === "downloading" && (
                <div className="update-card progress-card" role="status" aria-live="polite">
                  <div className="update-icon downloading-icon"><ArrowDownToLine size={20} /></div>
                  <div className="update-kicker"><span className="update-kicker-dot" /> INSTALLING UPDATE</div>
                  <h3>Almost there.</h3>
                  <p className="update-description">Getting Parikaram {release ? displayVersion(release.tag_name) : ""} ready for you.</p>
                  <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
                  <div className="progress-label"><span>{progress < 100 ? "Downloading and installing" : "Finishing up"}</span><strong>{progress}%</strong></div>
                  <div className="install-note"><ShieldCheck size={14} /> Your tabs and settings are safe</div>
                </div>
              )}

              {phase === "installed" && (
                <div className="update-card installed-card" role="dialog" aria-labelledby="installed-title">
                  <div className="success-mark"><Check size={20} /></div>
                  <div className="update-kicker success-kicker"><span className="success-dot" /> READY TO RELAUNCH</div>
                  <h3 id="installed-title">Update complete.</h3>
                  <p className="update-description">Parikaram {release ? displayVersion(release.tag_name) : ""} is installed and ready.</p>
                  <div className="safe-note"><LockKeyhole size={14} /> Your windows will reopen exactly as you left them.</div>
                  <button className="update-now relaunch-button" onClick={relaunch}><RotateCw size={15} /> Relaunch Parikaram <span>→</span></button>
                </div>
              )}
            </div>
            <div className="browser-statusbar"><span><ShieldCheck size={12} /> Protected</span><span className="status-right">{os} <i /> v{version}</span></div>
          </section>
          <div className="scene-caption"><span className="caption-line" /> A browser that takes care of the details <span className="caption-line" /></div>
        </div>
      </section>

      <footer className="demo-footer">
        <div className="footer-left"><span className="footer-brand-mark"><Sparkles size={12} /></span><span>Parikaram</span><span className="footer-separator">·</span><span>Update experience preview</span></div>
        <div className="footer-right">
          {message && <span className="api-message" role="status">{message}</span>}
          <button className="check-link" onClick={() => void checkForUpdates(false)} disabled={checking}>
            {checking ? <LoaderCircle className="spin" size={13} /> : <RotateCw size={13} />}
            {checking ? "Checking…" : "Check for updates"}
          </button>
          <a href={RELEASES_PAGE} target="_blank" rel="noreferrer" aria-label="View GitHub releases"><Github size={15} /></a>
          <a href="/" aria-label="About Parikaram"><CircleHelp size={15} /></a>
        </div>
      </footer>
    </main>
  );
}
