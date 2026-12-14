import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowLeft,
  ArrowRight,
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
} from "lucide-react";
import type { BrowserSnapshot } from "../types/browser";
import type { ShieldStatus, BlockedEvent, DownloadRecord } from "../types/store";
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
}

const drag: DragRegionStyle = { WebkitAppRegion: "drag" };
const noDrag: DragRegionStyle = { WebkitAppRegion: "no-drag" };

const TRAFFIC_LIGHTS: { action: "minimize" | "maximize" | "close"; label: string; color: string }[] = [
  { action: "minimize", label: "Minimize window", color: "#f7c860" },
  { action: "maximize", label: "Maximize or restore window", color: "#4ade80" },
  { action: "close", label: "Close window", color: "#fb7185" },
];

export function TopBar({
  snap,
  onRefresh,
  onToggleSplit,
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
}: TopBarProps) {
  const [omniboxDraft, setOmniboxDraft] = useState<string | null>(null);
  const [extensionsOpen, setExtensionsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const omniboxRef = useRef<HTMLInputElement>(null);
  const extensionsRef = useRef<HTMLDivElement>(null);
  const downloadsRef = useRef<HTMLDivElement>(null);
  const activeDownloads = downloads.filter((download) => download.status === "in_progress").length;

  const activeTab = snap?.tabs.find((t) => t.id === snap?.active_tab_id) ?? null;
  const activeUrl = activeTab?.url ?? "";
  const startSurface = isStartUrl(activeUrl);
  const activeDomain = startSurface ? "" : getHost(activeUrl);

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

  // Extensions popover closes on an outside click, like the shield popover.
  useEffect(() => {
    if (!extensionsOpen) return;
    const handler = (e: MouseEvent) => {
      if (extensionsRef.current && !extensionsRef.current.contains(e.target as Node)) {
        setExtensionsOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [extensionsOpen]);

  // The downloads popover mirrors the shield popover: one anchor, outside click closes.
  useEffect(() => {
    if (!downloadsOpen) return;
    const handler = (e: MouseEvent) => {
      if (downloadsRef.current && !downloadsRef.current.contains(e.target as Node)) {
        onDownloadsPopoverToggle?.(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [downloadsOpen, onDownloadsPopoverToggle]);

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
            disabled={!isReady}
            aria-label="Back"
            title="Back"
            className="icon-btn"
          >
            <ArrowLeft size={15} />
          </button>
          <button
            onClick={() => hasActiveTab && invoke("go_forward_tab", { tabId: snap!.active_tab_id! }).then(onRefresh).catch(console.error)}
            disabled={!isReady}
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

      {/* ── Right: shield, split, copilot, extensions ── */}
      <div className="flex shrink-0 items-center gap-0.5" style={noDrag}>
        <div className="relative">
          <button
            onClick={() => onShieldPopoverToggle(!shieldOpen)}
            aria-expanded={shieldOpen}
            aria-haspopup="dialog"
            aria-label={showShield ? `Shields up, ${totalBlocked} blocked` : "Shields paused"}
            title={showShield ? `Shields up · ${totalBlocked} blocked` : "Shields paused"}
            className={`icon-btn gap-1 px-2 text-[10.5px] font-medium ${
              showShield ? "text-emerald-500" : "text-rose-400"
            }`}
          >
            {showShield ? <ShieldCheck size={14} /> : <ShieldOff size={14} />}
            <span className="mono tabular-nums">{totalBlocked > 99 ? "99+" : totalBlocked}</span>
          </button>

          {shieldOpen && (
            <div
              role="dialog"
              aria-label="Shields"
              className="glass animate-rise edge-light absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden bg-[var(--glass-strong)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--stroke-soft)] px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={13} className="text-emerald-500" />
                  <span className="text-[12px] font-medium">Parikaram Shields</span>
                </div>
                <button
                  onClick={handleGlobalToggle}
                  className={`mono rounded-full px-2 py-[3px] text-[9.5px] font-medium ${
                    shieldEnabled ? "bg-emerald-500/15 text-emerald-500" : "bg-rose-500/15 text-rose-400"
                  }`}
                >
                  {shieldEnabled ? "ON" : "OFF"}
                </button>
              </div>

              <div className="max-h-80 space-y-3 overflow-y-auto p-3.5">
                <div className="flex items-center justify-between">
                  <span className="mono max-w-44 truncate text-[10.5px] text-[var(--text-muted)]">
                    {activeDomain || "(no domain)"}
                  </span>
                  <button
                    onClick={handleDomainToggle}
                    className={`rounded-full px-2 py-[3px] text-[9.5px] ${
                      domainShieldEnabled ? "bg-emerald-500/15 text-emerald-500" : "bg-amber-500/15 text-amber-500"
                    }`}
                  >
                    {domainShieldEnabled ? "Shields ON" : "PAUSED"}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div className="glass-soft px-2.5 py-2">
                    <div className="mono text-[15px] text-[var(--text-primary)]">{totalBlocked}</div>
                    <div className="text-[9.5px] uppercase tracking-widest text-[var(--text-muted)]">Blocked</div>
                  </div>
                  <div className="glass-soft px-2.5 py-2">
                    <div className="mono text-[15px] text-[var(--text-primary)]">{shieldStatus?.custom_rules_count ?? 0}</div>
                    <div className="text-[9.5px] uppercase tracking-widest text-[var(--text-muted)]">Rules</div>
                  </div>
                </div>

                {(shieldStatus?.recent_blocked?.length ?? 0) > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[9.5px] uppercase tracking-widest text-[var(--text-muted)]">
                      <span>Recently blocked</span>
                      <button onClick={handleResetStats} className="text-rose-400 normal-case tracking-normal hover:text-rose-300">
                        Reset
                      </button>
                    </div>
                    {(shieldStatus?.recent_blocked ?? []).slice(-4).reverse().map((evt: BlockedEvent, i: number) => (
                      <div key={i} className="mono truncate rounded-md bg-[var(--glass-quiet)] px-2 py-1 text-[10px] text-[var(--text-secondary)]" title={evt.url}>
                        {evt.domain}
                      </div>
                    ))}
                  </div>
                )}

                <button onClick={handleAddCustomRule} className="btn-soft w-full" disabled={!activeDomain}>
                  Block {activeDomain || "this domain"}
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          onClick={onToggleSplit}
          aria-label="Toggle split view"
          aria-pressed={!!snap?.split_tab_id}
          title={`Toggle split view (${formatShortcut(["Shift", "Mod", "\\"])})`}
          className="icon-btn"
        >
          <SplitSquareHorizontal size={14} />
        </button>

        <div className="relative" ref={downloadsRef}>
          <button
            onClick={() => onDownloadsPopoverToggle?.(!downloadsOpen)}
            aria-expanded={downloadsOpen}
            aria-haspopup="dialog"
            aria-label={activeDownloads > 0 ? `Downloads, ${activeDownloads} active` : "Downloads"}
            title={activeDownloads > 0 ? `Downloads · ${activeDownloads} active` : "Downloads"}
            className={`icon-btn ${activeDownloads > 0 ? "text-[var(--accent)]" : ""}`}
          >
            <Download
              size={14}
              aria-hidden="true"
              className={activeDownloads > 0 ? "animate-pulse" : undefined}
            />
          </button>

          {downloadsOpen && (
            <DownloadsPopover downloads={downloads} onRefresh={() => onDownloadsRefresh?.()} />
          )}
        </div>

        {onToggleAiSidebar && (
          <button
            onClick={onToggleAiSidebar}
            aria-label="Toggle neural copilot"
            aria-pressed={aiOpen}
            title={`Neural copilot (${formatShortcut(["Mod", "E"])})`}
            className="icon-btn"
          >
            <Sparkles size={14} />
          </button>
        )}

        <div className="relative" ref={extensionsRef}>
          <button
            onClick={() => setExtensionsOpen((p) => !p)}
            aria-expanded={extensionsOpen}
            aria-haspopup="dialog"
            aria-label="Extensions"
            title="Extensions"
            className="icon-btn"
          >
            <Puzzle size={14} />
          </button>

          {extensionsOpen && (
            <div
              role="dialog"
              aria-label="Extensions"
              className="glass animate-rise absolute right-0 top-full z-50 mt-2 w-64 bg-[var(--glass-strong)] p-3.5"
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
                  setExtensionsOpen(false);
                  onShieldPopoverToggle(true);
                }}
                className="btn-soft mt-2.5 w-full"
              >
                <ShieldCheck size={12} /> Manage shields
              </button>
            </div>
          )}
        </div>

        <span aria-hidden="true" className="mx-1 h-4 w-px bg-[var(--stroke)]" />

        {onToggleWorkMode && (
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => workMode && onToggleWorkMode()}
              aria-label="Browser mode"
              aria-pressed={!workMode}
              title="Browser mode"
              className="icon-btn"
            >
              <Layers size={13} />
            </button>
            <button
              onClick={() => !workMode && onToggleWorkMode()}
              aria-label="Spatial work canvas"
              aria-pressed={workMode}
              title={`Spatial work canvas (${formatShortcut(["Shift", "Mod", "W"])})`}
              className="icon-btn"
            >
              <Grid3X3 size={13} />
            </button>
          </div>
        )}

        {snap?.split_tab_id && isReady && (
          <span className="mono ml-1 rounded-full bg-[var(--glass-quiet)] px-2 py-[3px] text-[9px] uppercase tracking-widest text-[var(--text-muted)]">
            Split
          </span>
        )}
        {workMode && (
          <span className="mono ml-1 rounded-full px-2 py-[3px] text-[9px] uppercase tracking-widest" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
            Canvas
          </span>
        )}

        <span aria-hidden="true" className="mx-1 h-4 w-px bg-[var(--stroke)]" />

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
