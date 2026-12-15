import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Columns2,
  Rows2,
  RotateCw,
  Lock,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  SplitSquareHorizontal,
  Grid3X3,
  Layers,
  Puzzle,
  Download,
  ExternalLink,
  Users,
  UserPlus,
  X,
} from "lucide-react";
import type { BrowserSnapshot, HistoryChangedPayload, HistoryState, SplitOrientation } from "../types/browser";
import { HAS_TAURI } from "../lib/tauri";
import type { ShieldStatus, DownloadRecord, DownloadProgressPayload } from "../types/store";
import { DownloadsPopover } from "./DownloadsPopover";
import type { DragRegionStyle } from "../types/style";
import { getHost } from "../lib/url";
import { isStartUrl } from "../lib/start-page";
import { formatShortcut } from "../utils/shortcuts";
import { ShortcutBadge } from "./ShortcutBadge";
import { AboutModal, ParikaramLogo } from "./ParikaramLogo";

interface TopBarProps {
  snap: BrowserSnapshot | null;
  onRefresh: () => void;
  onToggleSplit: () => void;
  /** Applies an explicit split pair + layout (Side-by-Side / Top-Bottom). */
  onApplySplit?: (secondaryTabId: string | null, orientation: SplitOrientation) => void;
  /** Splits the active tab with the next candidate in the requested layout. */
  onSplitActiveWithNext?: (orientation: SplitOrientation) => void;
  /** Swaps the primary and secondary split panes. */
  onSwapSplitPanes?: () => void;
  onOpenCommandPalette: () => void;
  onToggleAiSidebar?: () => void;
  shieldStatus?: ShieldStatus | null;
  onShieldStatusChange: (status: ShieldStatus) => void;
  shieldOpen: boolean;
  onShieldPopoverToggle: (open: boolean) => void;
  workMode?: boolean;
  onToggleWorkMode?: () => void;
  aiOpen?: boolean;
  downloads?: DownloadRecord[];
  downloadsOpen?: boolean;
  onDownloadsPopoverToggle?: (open: boolean) => void;
  onDownloadsRefresh?: () => void;
  /** Latest live WebView2 download progress (ring animation + popover bar). */
  downloadProgress?: DownloadProgressPayload | null;
  extensionsOpen?: boolean;
  onExtensionsPopoverToggle?: (open: boolean) => void;
  /** Native Google account-switcher popover (same-tab /u/<n>/ switching). */
  accountsOpen?: boolean;
  onAccountsPopoverToggle?: (open: boolean) => void;
}

const drag: DragRegionStyle = { WebkitAppRegion: "drag" };
const noDrag: DragRegionStyle = { WebkitAppRegion: "no-drag" };

/**
 * Uniform right-side toolbar button: 32px square (or pill for the Shields
 * counter), rounded-lg, subtle hover, and a crisp `border-white/10` active
 * state so every action reads as one coherent control group.
 */
const toolbarBtn = (active = false) =>
  `flex h-8 items-center justify-center rounded-lg border transition-colors duration-150 ${
    active
      ? "border-white/10 bg-white/[0.08] text-[var(--text-primary)]"
      : "border-transparent text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
  }`;

const TRAFFIC_LIGHTS: { action: "minimize" | "maximize" | "close"; label: string; color: string }[] = [
  { action: "minimize", label: "Minimize window", color: "#f7c860" },
  { action: "maximize", label: "Maximize or restore window", color: "#4ade80" },
  { action: "close", label: "Close window", color: "#fb7185" },
];

/** Google Workspace / Google web apps that expose the One-Bar multi-account
 * switcher. On these hosts the TopBar renders a native "Accounts" pill that
 * performs YouTube-style SAME-TAB account switching (`/u/<n>/` path rewrite),
 * because Gmail/Drive embed the switcher in a hardened cross-origin
 * `ogs.google.com` iframe whose sandbox strips popups and top-navigation. */
const GOOGLE_WORKSPACE_HOSTS = [
  "mail.google.com",
  "drive.google.com",
  "docs.google.com",
  "sheets.google.com",
  "slides.google.com",
  "calendar.google.com",
  "keep.google.com",
  "meet.google.com",
  "photos.google.com",
];

export function isGoogleWorkspaceUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    return GOOGLE_WORKSPACE_HOSTS.includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Current Google multi-login slot (`/u/<n>/`), defaulting to 0. */
export function getGoogleAccountSlot(url: string): number {
  const match = url.match(/\/u\/(\d+)/);
  return match ? Number(match[1]) : 0;
}

/** Mirrors Rust `rewrite_google_account_slot_url`: rewrites `/u/<n>` to
 * `/u/<slot>`, or inserts `/u/<slot>/` after the app segment when the URL
 * has no slot yet. Only http(s) *.google.com URLs are accepted. */
export function rewriteGoogleAccountSlotUrl(url: string, slot: number): string | null {
  if (!Number.isInteger(slot) || slot < 0 || slot > 9) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== "google.com" && !host.endsWith(".google.com")) return null;
  const trailing = parsed.pathname.endsWith("/");
  let segments = parsed.pathname.split("/").filter((segment) => segment.length > 0);
  let replaced = false;
  for (let i = 0; i < segments.length - 1; i++) {
    if (segments[i] === "u" && /^\d+$/.test(segments[i + 1])) {
      segments[i + 1] = String(slot);
      replaced = true;
      break;
    }
  }
  if (!replaced) {
    const knownAppSegments = [
      "mail", "drive", "docs", "sheets", "slides", "calendar", "keep", "meet", "photos",
    ];
    const prefix = host === "mail.google.com" ? "mail" : host === "drive.google.com" ? "drive" : "";
    const first = segments[0] ?? "";
    const app = knownAppSegments.includes(first) ? first : prefix;
    const inserted: string[] = [];
    if (app) inserted.push(app);
    inserted.push("u", String(slot));
    segments = [...inserted, ...segments];
  }
  let newPath = "/" + segments.join("/");
  if (trailing && !newPath.endsWith("/")) newPath += "/";
  parsed.pathname = newPath;
  return parsed.toString();
}

/** Builds Google's same-tab multi-account URLs - the exact `continue=`
 * round-trip YouTube uses when adding or re-authenticating an account. */
export function buildGoogleAuthContinueUrl(
  kind: "AddSession" | "AccountChooser",
  url: string,
): string {
  return `https://accounts.google.com/${kind}?continue=${encodeURIComponent(url)}`;
}

export function TopBar({
  snap,
  onRefresh,
  onToggleSplit,
  onApplySplit,
  onSplitActiveWithNext,
  onSwapSplitPanes,
  onOpenCommandPalette,
  onToggleAiSidebar,
  aiOpen,
  shieldStatus,
  onShieldStatusChange,
  shieldOpen,
  onShieldPopoverToggle,
  workMode,
  onToggleWorkMode,
  downloads = [],
  downloadsOpen = false,
  onDownloadsPopoverToggle,
  onDownloadsRefresh,
  downloadProgress = null,
  extensionsOpen = false,
  onExtensionsPopoverToggle,
  accountsOpen = false,
  onAccountsPopoverToggle,
}: TopBarProps) {
  const [omniboxDraft, setOmniboxDraft] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const omniboxRef = useRef<HTMLInputElement>(null);
  const shieldBtnRef = useRef<HTMLButtonElement>(null);
  const shieldPanelRef = useRef<HTMLDivElement>(null);
  const extensionsBtnRef = useRef<HTMLButtonElement>(null);
  const extensionsPanelRef = useRef<HTMLDivElement>(null);
  const downloadsBtnRef = useRef<HTMLButtonElement>(null);
  const downloadsPanelRef = useRef<HTMLSpanElement>(null);
  const splitBtnRef = useRef<HTMLButtonElement>(null);
  const splitPanelRef = useRef<HTMLDivElement>(null);
  const accountsBtnRef = useRef<HTMLButtonElement>(null);
  const accountsPanelRef = useRef<HTMLDivElement>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  // WebView2 native CanGoBack/CanGoForward for the active tab (SPA-aware on
  // YouTube/Shorts); `null` fields mean "unknown" and keep buttons enabled.
  const [historyState, setHistoryState] = useState<HistoryState | null>(null);
  const activeDownloads = downloads.filter((download) => download.status === "in_progress").length;
  // Live native DownloadOperation progress drives the button ring; the
  // completed phase keeps a brief green bounce before App clears it.
  const liveDownload =
    downloadProgress &&
    (downloadProgress.phase === "started" || downloadProgress.phase === "progress")
      ? downloadProgress
      : null;
  const justCompletedDownload =
    downloadProgress && downloadProgress.phase === "completed" ? downloadProgress : null;

  const activeTab = snap?.tabs.find((t) => t.id === snap?.active_tab_id) ?? null;
  const activeUrl = activeTab?.url ?? "";
  const startSurface = isStartUrl(activeUrl);
  const activeDomain = startSurface ? "" : getHost(activeUrl);
  // Native Google account switcher: shown on Google Workspace hosts only.
  const isGoogleWorkspace = isGoogleWorkspaceUrl(activeUrl);
  const googleAccountSlot = getGoogleAccountSlot(activeUrl);

  // Show whatever the user is typing; otherwise follow the active tab's URL.
  const omniboxValue = omniboxDraft ?? (startSurface ? "" : activeUrl);

  // Single commit path: the form's submit (Enter) and blur both call this,
  // and nothing navigates when the value did not actually change.
  const commitOmnibox = () => {
    const next = (omniboxDraft ?? "").trim();
    setOmniboxDraft(null);
    if (!next || !snap?.active_tab_id || next === activeUrl) return;
    invoke("navigate_tab", { tabId: snap.active_tab_id, input: next }).then(onRefresh).catch(console.error);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    commitOmnibox();
  };

  const shieldEnabled = shieldStatus?.enabled ?? true;
  const domainShieldEnabled = shieldStatus?.active_domain_enabled ?? true;
  const totalBlocked = shieldStatus?.total_blocked ?? 0;
  const showShield = shieldEnabled && domainShieldEnabled;
  const blockedDomains = shieldStatus?.blocked_by_domain ?? [];

  const applyShieldStatus = (status: ShieldStatus) => {
    onShieldStatusChange(status);
  };

  const handleGlobalToggle = async () => {
    await invoke("toggle_global_shield", { activeUrl: activeTab?.url, activeTabId: snap?.active_tab_id })
      .then((s) => applyShieldStatus(s as ShieldStatus))
      .catch(console.error);
  };

  const handleDomainToggle = async () => {
    if (!shieldStatus) return;
    await invoke("toggle_domain_shield", { domain: activeDomain, activeUrl: activeTab?.url, activeTabId: snap?.active_tab_id })
      .then((s) => applyShieldStatus(s as ShieldStatus))
      .catch(console.error);
  };

  const handleAddCustomRule = async () => {
    await invoke("add_custom_filter_rule", {
      rule: `||${activeDomain}^`,
      activeUrl: activeTab?.url,
      activeTabId: snap?.active_tab_id,
    })
      .then((s) => applyShieldStatus(s as ShieldStatus))
      .catch(console.error);
  };

  const handleResetStats = async () => {
    await invoke("reset_shield_stats", { activeUrl: activeTab?.url, activeTabId: snap?.active_tab_id })
      .then((s) => applyShieldStatus(s as ShieldStatus))
      .catch(console.error);
  };

  // Same-tab navigation of the active tab - the instant YouTube-style
  // account switch (`/u/<n>/` rewrite) and the AddSession/AccountChooser
  // round-trip both ride this single path.
  const navigateActiveTab = (url: string) => {
    if (!snap?.active_tab_id) return;
    invoke("navigate_tab", { tabId: snap.active_tab_id, input: url })
      .then(onRefresh)
      .catch(console.error);
  };

  const switchGoogleAccountSlot = (slot: number) => {
    const target = rewriteGoogleAccountSlotUrl(activeUrl, slot);
    onAccountsPopoverToggle?.(false);
    if (target) navigateActiveTab(target);
  };

  const handleWindowAction = async (action: "minimize" | "maximize" | "close") => {
    try {
      const win = getCurrentWindow();
      if (action === "minimize") await win.minimize();
      else if (action === "maximize") await win.toggleMaximize();
      else await win.close();
    } catch (e) {
      console.error("Window control failed:", e);
    }
  };

  // ── Popover viewport anchoring & outside-click dismissal ─────────────
  // Every TopBar popover is rendered `position: fixed` below its trigger,
  // clamped so it can never extend above the window top (y < 0) or off the
  // right edge: the header, stats and footer stay 100% visible.
  const anyPopoverOpen = shieldOpen || downloadsOpen || extensionsOpen || splitOpen || accountsOpen;

  const closeAllPopovers = useCallback(() => {
    onShieldPopoverToggle(false);
    onDownloadsPopoverToggle?.(false);
    onExtensionsPopoverToggle?.(false);
    onAccountsPopoverToggle?.(false);
    setSplitOpen(false);
  }, [onShieldPopoverToggle, onDownloadsPopoverToggle, onExtensionsPopoverToggle, onAccountsPopoverToggle]);

  const anchorFor = (el: HTMLElement | null): { top: number; right: number } => {
    if (!el) return { top: 48, right: 12 };
    const rect = el.getBoundingClientRect();
    return {
      top: Math.max(rect.bottom + 8, 48),
      right: Math.max(window.innerWidth - rect.right, 12),
    };
  };

  const panelStyle = (anchor: { top: number; right: number }): React.CSSProperties => ({
    position: "fixed",
    top: anchor.top,
    right: anchor.right,
    maxHeight: "calc(100vh - 64px)",
    overflowY: "auto",
    zIndex: 50,
  });

  useEffect(() => {
    if (!anyPopoverOpen) return;
    // Capture-phase pointerdown: any click in empty TopBar/Sidebar space or
    // on the transparent backdrop closes every open popover immediately.
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      const insidePanel = [
        shieldPanelRef,
        extensionsPanelRef,
        downloadsPanelRef,
        splitPanelRef,
        accountsPanelRef,
      ].some((ref) => ref.current?.contains(target));
      if (!insidePanel) closeAllPopovers();
    };
    // The webpage area is a native child webview sitting above the React
    // shell; clicking it blurs the shell window, so blur also dismisses the
    // popover instead of leaving it stuck open until Esc.
    const onBlur = () => closeAllPopovers();
    // Escape dismisses every open popover as well.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAllPopovers();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("blur", onBlur);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [anyPopoverOpen, closeAllPopovers]);

  // Keeps Back/Forward honest on SPA-heavy sites: query the native
  // CanGoBack/CanGoForward when the active tab changes, then follow every
  // WebView2 `HistoryChanged` event (fires for `pushState` entries too).
  useEffect(() => {
    const tabId = snap?.active_tab_id;
    if (!tabId || !HAS_TAURI) {
      setHistoryState(null);
      return;
    }
    let cancelled = false;
    invoke<HistoryState>("get_history_state", { tabId })
      .then((state) => {
        if (!cancelled) setHistoryState(state);
      })
      .catch(() => setHistoryState(null));
    let unlistenFn: (() => void) | undefined;
    listen<HistoryChangedPayload>("parikaram://history-changed", (event) => {
      if (event.payload.tabId !== tabId) return;
      setHistoryState({
        canGoBack: event.payload.canGoBack,
        canGoForward: event.payload.canGoForward,
      });
    })
      .then((fn) => {
        unlistenFn = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlistenFn?.();
    };
  }, [snap?.active_tab_id]);

  const hasActiveTab = !!snap && !!snap.active_tab_id;
  const isReady = hasActiveTab && activeTab !== null;
  const isHttps = activeUrl.startsWith("https://");

  return (
    <header className="chrome-bar select-none" style={drag} data-tauri-drag-region>
      {/* ── Left: wordmark and history navigation ── */}
      <div className="flex shrink-0 items-center gap-2" style={noDrag}>
        <button
          onClick={() => setAboutOpen(true)}
          aria-label="About Parikaram"
          title="About Parikaram"
          className="flex items-center gap-2 rounded-[8px] px-1 py-0.5 pr-1 transition-colors hover:bg-[var(--glass-quiet)]"
        >
          <ParikaramLogo size="sm" variant="dark" />
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            Parikaram
          </span>
        </button>

        <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-[var(--stroke)]" />

        <div className="flex items-center gap-0.5">
          <button
            onClick={() => hasActiveTab && invoke("go_back_tab", { tabId: snap!.active_tab_id! }).then(onRefresh).catch(console.error)}
            disabled={!isReady || historyState?.canGoBack === false}
            aria-label="Back"
            title="Back (includes YouTube/Shorts in-page history)"
            className="icon-btn"
          >
            <ArrowLeft size={15} />
          </button>
          <button
            onClick={() => hasActiveTab && invoke("go_forward_tab", { tabId: snap!.active_tab_id! }).then(onRefresh).catch(console.error)}
            disabled={!isReady || historyState?.canGoForward === false}
            aria-label="Forward"
            title="Forward"
            className="icon-btn"
          >
            <ArrowRight size={15} />
          </button>
          <button
            onClick={() => hasActiveTab && invoke("reload_tab", { tabId: snap!.active_tab_id! }).then(onRefresh).catch(console.error)}
            disabled={!isReady}
            aria-label="Reload"
            title="Reload"
            className="icon-btn"
          >
            <RotateCw size={14} />
          </button>
        </div>
      </div>

      {/* ── Centre: floating pill omnibar ── */}
      <form onSubmit={handleSubmit} className="mx-auto min-w-0 flex-1 px-2">
        <div className="omnibar mx-auto max-w-[720px]">
          <span aria-hidden="true" className="text-[var(--text-muted)]">
            {isHttps ? <Lock size={12} /> : <ShieldAlert size={12} />}
          </span>
          <input
            ref={omniboxRef}
            style={noDrag}
            data-omnibox="true"
            type="text"
            spellCheck={false}
            aria-label="Address and search bar"
            value={omniboxValue}
            onChange={(e) => setOmniboxDraft(e.target.value)}
            onBlur={commitOmnibox}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setOmniboxDraft(null);
                e.currentTarget.blur();
              }
            }}
            className="mono min-w-0 flex-1 bg-transparent text-[12px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
            placeholder={startSurface ? "Search or enter a URL" : isReady ? "Search or enter a URL" : "Parikaram"}
          />

          {activeTab && isReady && !startSurface && (
            <span
              className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-[3px] text-[9.5px] font-medium tracking-wide ${
                isHttps
                  ? "bg-emerald-500/15 text-emerald-500"
                  : "bg-amber-500/15 text-amber-500"
              }`}
            >
              {isHttps ? <Lock size={8} /> : <ShieldAlert size={8} />}
              <span className="hidden sm:inline">{isHttps ? "HTTPS" : "NOT SECURE"}</span>
            </span>
          )}

          <button
            type="button"
            style={noDrag}
            onClick={onOpenCommandPalette}
            aria-label="Open command palette"
            title={`Command palette (${formatShortcut(["Mod", "K"])})`}
            className="mono flex shrink-0 items-center gap-1 rounded-full border border-[var(--stroke-soft)] bg-[var(--glass-quiet)] px-2 py-[4px] text-[10px] text-[var(--text-secondary)] transition-colors duration-200 hover:border-[var(--stroke-strong)] hover:text-[var(--text-primary)]"
          >
            <ShortcutBadge keys={["Mod", "K"]} />
          </button>
        </div>
      </form>

      {/* ── Right: shields, split, downloads, copilot, extensions, canvas ── */}
      <div className="flex shrink-0 items-center gap-1.5" style={noDrag}>
        {/* Transparent full-screen backdrop: while any popover is open, every
            click outside a panel (empty TopBar/Sidebar space included) lands
            here and dismisses the popover instantly. */}
        {anyPopoverOpen && (
          <div
            aria-hidden="true"
            className="fixed inset-0 z-40"
            onPointerDown={closeAllPopovers}
          />
        )}

        {/* Native Google account switcher (Google Workspace hosts only):
            same-tab /u/<n>/ switching + AddSession/AccountChooser, exactly
            the mechanism that makes YouTube multi-account work natively. */}
        {isGoogleWorkspace && hasActiveTab && (
          <button
            ref={accountsBtnRef}
            onClick={() => onAccountsPopoverToggle?.(!accountsOpen)}
            aria-expanded={accountsOpen}
            aria-haspopup="menu"
            aria-label={`Google accounts, active account ${googleAccountSlot + 1}`}
            title="Google account switcher (same-tab, like YouTube)"
            className={`${toolbarBtn(accountsOpen)} gap-1.5 px-2 text-[10.5px] font-medium`}
          >
            <Users size={14} />
            <span>Accounts</span>
            <span className="mono rounded-full bg-[var(--glass-hover)] px-1.5 py-[1px] text-[9px] text-[var(--text-secondary)]">
              #{googleAccountSlot + 1}
            </span>
          </button>
        )}

        {isGoogleWorkspace && accountsOpen && (
          <div
            ref={accountsPanelRef}
            role="menu"
            aria-label="Google accounts"
            style={panelStyle(anchorFor(accountsBtnRef.current))}
            className="glass animate-rise edge-light w-72 bg-[var(--glass-strong)] p-1.5"
          >
            <div className="flex items-center justify-between border-b border-[var(--stroke-soft)] px-2 py-1.5">
              <span className="text-[11.5px] font-medium">Google Accounts</span>
              <span className="mono rounded-full bg-[var(--glass-quiet)] px-2 py-[2px] text-[9px] text-[var(--text-muted)]">
                Account #{googleAccountSlot + 1} (/u/{googleAccountSlot})
              </span>
            </div>

            <div className="mt-1.5 space-y-0.5">
              {[0, 1, 2, 3].map((slot) => {
                const active = slot === googleAccountSlot;
                return (
                  <button
                    key={slot}
                    role="menuitem"
                    onClick={() => switchGoogleAccountSlot(slot)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors ${
                      active
                        ? "bg-white/[0.08] text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Users size={12} />
                    <span className="flex-1">Account {slot + 1}</span>
                    <span className="mono text-[9px] text-[var(--text-muted)]">/u/{slot}</span>
                    {active && (
                      <span className="mono text-[9px] text-emerald-500">active</span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="my-1 h-px bg-[var(--stroke-soft)]" />

            <button
              role="menuitem"
              onClick={() => {
                onAccountsPopoverToggle?.(false);
                navigateActiveTab(buildGoogleAuthContinueUrl("AddSession", activeUrl));
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
            >
              <UserPlus size={12} /> Add / Sign in to Another Account
            </button>
            <button
              role="menuitem"
              onClick={() => {
                onAccountsPopoverToggle?.(false);
                navigateActiveTab(buildGoogleAuthContinueUrl("AccountChooser", activeUrl));
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
            >
              <Users size={12} /> Choose Account (AccountChooser)
            </button>
            <button
              role="menuitem"
              onClick={() => {
                onAccountsPopoverToggle?.(false);
                invoke("create_tab", { url: "https://myaccount.google.com/", pinned: false })
                  .then(onRefresh)
                  .catch(console.error);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
            >
              <ExternalLink size={12} /> Manage Google Account
            </button>
          </div>
        )}

        <button
          ref={shieldBtnRef}
          onClick={() => onShieldPopoverToggle(!shieldOpen)}
          aria-expanded={shieldOpen}
          aria-haspopup="dialog"
          aria-label={showShield ? `Shields up, ${totalBlocked} blocked` : "Shields paused"}
          title={showShield ? `Shields up · ${totalBlocked} blocked` : "Shields paused"}
          className={`${toolbarBtn(shieldOpen)} gap-1 px-2 text-[10.5px] font-medium ${
            showShield ? "text-emerald-500" : "text-rose-400"
          }`}
        >
          {showShield ? <ShieldCheck size={14} /> : <ShieldOff size={14} />}
          <span className="mono tabular-nums">{totalBlocked > 99 ? "99+" : totalBlocked}</span>
        </button>

        {shieldOpen && (
          <div
            ref={shieldPanelRef}
            role="dialog"
            aria-label="Shields"
            style={panelStyle(anchorFor(shieldBtnRef.current))}
            className="glass animate-rise edge-light w-80 bg-[var(--glass-strong)]"
          >
            <div className="flex items-center justify-between border-b border-[var(--stroke-soft)] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <ShieldCheck size={13} className="text-emerald-500" />
                <span className="text-[12px] font-medium">Parikaram Shields</span>
              </div>
              <button
                onClick={handleGlobalToggle}
                title={shieldEnabled ? "Shields are active — click to pause globally" : "Shields are paused — click to activate"}
                className={`mono rounded-full px-2 py-[3px] text-[9.5px] font-medium ${
                  shieldEnabled ? "bg-emerald-500/15 text-emerald-500" : "bg-rose-500/15 text-rose-400"
                }`}
              >
                {shieldEnabled ? "Active" : "Paused"}
              </button>
            </div>

            <div className="space-y-3 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="mono min-w-0 truncate text-[10.5px] text-[var(--text-muted)]">
                  {activeDomain || "(no domain)"}
                </span>
                <button
                  onClick={handleDomainToggle}
                  disabled={!activeDomain}
                  title={
                    domainShieldEnabled
                      ? `Pause Shields for ${activeDomain}`
                      : `Resume Shields for ${activeDomain}`
                  }
                  className={`shrink-0 rounded-full px-2 py-[3px] text-[9.5px] disabled:opacity-40 ${
                    domainShieldEnabled ? "bg-emerald-500/15 text-emerald-500" : "bg-amber-500/15 text-amber-500"
                  }`}
                >
                  {activeDomain
                    ? domainShieldEnabled
                      ? `Shields UP for ${activeDomain}`
                      : `Shields DOWN for ${activeDomain}`
                    : "No site"}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <div className="glass-soft px-2 py-2" title="Requests blocked on this site">
                  <div className="mono text-[15px] text-[var(--text-primary)]">{shieldStatus?.active_tab_blocked ?? 0}</div>
                  <div className="text-[9px] uppercase tracking-widest text-[var(--text-muted)]">Site blocked</div>
                </div>
                <div className="glass-soft px-2 py-2" title="Total requests blocked across all sites">
                  <div className="mono text-[15px] text-[var(--text-primary)]">{totalBlocked}</div>
                  <div className="text-[9px] uppercase tracking-widest text-[var(--text-muted)]">Total blocked</div>
                </div>
                <div className="glass-soft px-2 py-2" title="Custom filter rules you added">
                  <div className="mono text-[15px] text-[var(--text-primary)]">{shieldStatus?.custom_rules_count ?? 0}</div>
                  <div className="text-[9px] uppercase tracking-widest text-[var(--text-muted)]">Filter rules</div>
                </div>
              </div>

              {blockedDomains.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[9.5px] uppercase tracking-widest text-[var(--text-muted)]">
                    Blocked domains
                  </div>
                  {blockedDomains.slice(0, 6).map((entry) => (
                    <div
                      key={entry.domain}
                      title={entry.last_url}
                      className="flex items-center justify-between gap-2 rounded-md bg-[var(--glass-quiet)] px-2 py-1"
                    >
                      <span className="mono min-w-0 truncate text-[10px] text-[var(--text-secondary)]">
                        {entry.domain}
                      </span>
                      <span className="mono shrink-0 rounded-full bg-[var(--glass-hover)] px-1.5 py-[1px] text-[9px] text-[var(--text-muted)]">
                        {entry.count}\u00d7
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <button onClick={handleAddCustomRule} className="btn-soft w-full" disabled={!activeDomain}>
                Block {activeDomain || "this domain"}
              </button>

              <button
                onClick={handleResetStats}
                title="Clear the blocked-requests log and counters"
                className="w-full rounded-lg border border-transparent px-2 py-1.5 text-[10.5px] text-rose-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
              >
                Clear Log
              </button>
            </div>
          </div>
        )}

        {/* Split layout picker: Side-by-Side / Top-Bottom / Swap / Exit. */}
        <span className="relative flex" style={noDrag}>
          <button
            ref={splitBtnRef}
            onClick={() => setSplitOpen((p) => !p)}
            aria-label="Split view layout"
            aria-expanded={splitOpen}
            aria-haspopup="menu"
            aria-pressed={!!snap?.split_tab_id}
            title={`Split view (${formatShortcut(["Shift", "Mod", "\\"])})`}
            className={`${toolbarBtn(!!snap?.split_tab_id || splitOpen)} w-8`}
          >
            {snap?.split_tab_id && snap.split_orientation === "vertical" ? (
              <Rows2 size={14} />
            ) : (
              <SplitSquareHorizontal size={14} />
            )}
          </button>

          {splitOpen && (
            <div
              ref={splitPanelRef}
              role="menu"
              aria-label="Split layout"
              style={panelStyle(anchorFor(splitBtnRef.current))}
              className="glass animate-rise edge-light w-44 bg-[var(--glass-strong)] p-1"
            >
              {snap?.split_tab_id ? (
                <>
                  <button
                    role="menuitem"
                    onClick={() => {
                      onApplySplit?.(snap.split_tab_id, "horizontal");
                      setSplitOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                  >
                    <Columns2 size={12} /> Side-by-Side
                  </button>
                  <button
                    role="menuitem"
                    onClick={() => {
                      onApplySplit?.(snap.split_tab_id, "vertical");
                      setSplitOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                  >
                    <Rows2 size={12} /> Top-Bottom
                  </button>
                  <button
                    role="menuitem"
                    onClick={() => {
                      onSwapSplitPanes?.();
                      setSplitOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                  >
                    <ArrowLeftRight size={12} /> Swap panes
                  </button>
                  <button
                    role="menuitem"
                    onClick={() => {
                      onApplySplit?.(null, snap.split_orientation);
                      setSplitOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-rose-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                  >
                    <X size={12} /> Exit split
                  </button>
                </>
              ) : (
                <>
                  <button
                    role="menuitem"
                    onClick={() => {
                      if (onSplitActiveWithNext) onSplitActiveWithNext("horizontal");
                      else onToggleSplit();
                      setSplitOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                  >
                    <Columns2 size={12} /> Side-by-Side
                  </button>
                  <button
                    role="menuitem"
                    onClick={() => {
                      if (onSplitActiveWithNext) onSplitActiveWithNext("vertical");
                      else onToggleSplit();
                      setSplitOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                  >
                    <Rows2 size={12} /> Top-Bottom
                  </button>
                </>
              )}
            </div>
          )}
        </span>

        <span ref={downloadsPanelRef}>
          <button
            ref={downloadsBtnRef}
            onClick={() => onDownloadsPopoverToggle?.(!downloadsOpen)}
            aria-expanded={downloadsOpen}
            aria-haspopup="dialog"
            aria-label={
              liveDownload
                ? `Downloads, ${liveDownload.progressPercent}% of ${liveDownload.fileName}`
                : activeDownloads > 0
                  ? `Downloads, ${activeDownloads} active`
                  : "Downloads"
            }
            title={
              liveDownload
                ? `Downloading ${liveDownload.fileName} · ${liveDownload.progressPercent}%`
                : justCompletedDownload
                  ? `Downloaded ${justCompletedDownload.fileName}`
                  : activeDownloads > 0
                    ? `Downloads · ${activeDownloads} active`
                    : "Downloads"
            }
            className={`${toolbarBtn(downloadsOpen)} relative w-8 ${
              liveDownload || activeDownloads > 0
                ? "text-[var(--accent)]"
                : justCompletedDownload
                  ? "text-emerald-400"
                  : ""
            }`}
          >
            <span className="relative inline-flex">
              <Download
                size={14}
                aria-hidden="true"
                className={
                  liveDownload
                    ? "animate-pulse"
                    : justCompletedDownload
                      ? "animate-bounce"
                      : undefined
                }
              />
              {liveDownload && (
                <svg
                  className="pointer-events-none absolute -left-[6px] -top-[6px] h-[26px] w-[26px] -rotate-90"
                  viewBox="0 0 26 26"
                  aria-hidden="true"
                >
                  <circle
                    cx="13"
                    cy="13"
                    r="11"
                    fill="none"
                    stroke="var(--stroke-soft)"
                    strokeWidth="2"
                  />
                  <circle
                    cx="13"
                    cy="13"
                    r="11"
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 11}
                    strokeDashoffset={2 * Math.PI * 11 * (1 - liveDownload.progressPercent / 100)}
                    className="transition-[stroke-dashoffset] duration-300"
                  />
                </svg>
              )}
            </span>
          </button>

          {downloadsOpen && (
            <DownloadsPopover
              downloads={downloads}
              onRefresh={() => onDownloadsRefresh?.()}
              progress={liveDownload}
              anchorStyle={panelStyle(anchorFor(downloadsBtnRef.current))}
            />
          )}
        </span>

        {onToggleAiSidebar && (
          <button
            onClick={onToggleAiSidebar}
            aria-label="Toggle AI assistant"
            aria-pressed={aiOpen}
            title={`AI assistant (${formatShortcut(["Mod", "E"])})`}
            className={`${toolbarBtn(!!aiOpen)} w-8`}
          >
            <Sparkles size={14} />
          </button>
        )}

        <button
          ref={extensionsBtnRef}
          onClick={() => onExtensionsPopoverToggle?.(!extensionsOpen)}
          aria-expanded={extensionsOpen}
          aria-haspopup="dialog"
          aria-label="Extensions"
          title="Extensions"
          className={`${toolbarBtn(extensionsOpen)} w-8`}
        >
          <Puzzle size={14} />
        </button>

        {extensionsOpen && (
          <div
            ref={extensionsPanelRef}
            role="dialog"
            aria-label="Extensions"
            style={panelStyle(anchorFor(extensionsBtnRef.current))}
            className="glass animate-rise w-64 bg-[var(--glass-strong)] p-3.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium">Extensions</span>
              <span className="mono rounded-full bg-[var(--glass-quiet)] px-2 py-[2px] text-[9.5px] text-[var(--text-muted)]">
                0 installed
              </span>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
              Third-party extensions aren’t supported yet. Parikaram ships with built-in
              Shields and the Neural copilot instead.
            </p>
            <button
              onClick={() => {
                onExtensionsPopoverToggle?.(false);
                onShieldPopoverToggle(true);
              }}
              className="btn-soft mt-2.5 w-full"
            >
              <ShieldCheck size={12} /> Manage shields
            </button>
          </div>
        )}

        <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-[var(--stroke)]" />

        {onToggleWorkMode && (
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => workMode && onToggleWorkMode()}
              aria-label="Browser mode"
              aria-pressed={!workMode}
              title="Browser mode"
              className={`${toolbarBtn(!workMode)} w-8`}
            >
              <Layers size={13} />
            </button>
            <button
              onClick={() => !workMode && onToggleWorkMode()}
              aria-label="Work canvas"
              aria-pressed={workMode}
              title={`Work canvas (${formatShortcut(["Shift", "Mod", "W"])})`}
              className={`${toolbarBtn(workMode)} w-8`}
            >
              <Grid3X3 size={13} />
            </button>
          </div>
        )}

        {snap?.split_tab_id && isReady && (
          <span className="mono ml-0.5 rounded-full bg-[var(--glass-quiet)] px-2 py-[3px] text-[9px] uppercase tracking-widest text-[var(--text-muted)]">
            Split
          </span>
        )}
        {workMode && (
          <span className="mono ml-0.5 rounded-full px-2 py-[3px] text-[9px] uppercase tracking-widest" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
            Canvas
          </span>
        )}

        <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-[var(--stroke)]" />

        <div className="group flex items-center gap-1.5 pl-1 pr-1">
          {TRAFFIC_LIGHTS.map((light) => (
            <button
              key={light.action}
              onClick={() => void handleWindowAction(light.action)}
              aria-label={light.label}
              title={light.label}
              className="h-[11px] w-[11px] rounded-full border border-black/25 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-110 active:scale-95"
              style={{
                backgroundColor: light.color,
                boxShadow: "inset 0 1px 0 rgba(255,255,255,0.45)",
              }}
            />
          ))}
        </div>
      </div>

      {aboutOpen && <AboutModal onClose={() => setAboutOpen(false)} />}
    </header>
  );
}