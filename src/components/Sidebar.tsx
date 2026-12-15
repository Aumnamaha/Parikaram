import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Plus,
  Moon,
  Rows2,
  X,
  Pin,
  SplitSquareHorizontal,
  Folder,
  Briefcase,
  Sparkles,
  Globe,
  Heart,
  Star,
  BookOpen,
  Compass,
  Code2,
  Palette,
  Radio,
  Zap,
  Settings,
  User,
  Users,
  Calendar,
  Tag,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { BrowserSnapshot, SplitOrientation } from "../types/browser";
import { ProfileSwitcher } from "./ProfileSwitcher";
import type { ProfileRecord } from "../types/store";
import type { DragRegionStyle } from "../types/style";
import { getFavicon } from "../lib/url";
import { isStartUrl } from "../lib/start-page";
import { THEMES, type ThemeId } from "../lib/theme";
import { formatShortcut } from "../utils/shortcuts";
import { ShortcutBadge } from "./ShortcutBadge";

interface SidebarProps {
  snap: BrowserSnapshot | null;
  onRefresh: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  /** Applies a split pair with an explicit layout (Side-by-Side / Top-Bottom). */
  onApplySplit?: (secondaryTabId: string | null, orientation: SplitOrientation) => void;
  profiles?: ProfileRecord[];
  activeProfileId?: string;
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
}

const noDrag: DragRegionStyle = { WebkitAppRegion: "no-drag" };

function TabFavicon({ url }: { url: string }) {
  const src = isStartUrl(url) ? "" : getFavicon(url);
  if (!src) {
    return <span aria-hidden="true" className="h-3 w-3 flex-shrink-0 rounded-[3px] bg-[var(--glass-hover)]" />;
  }
  return <img src={src} alt="" className="h-3 w-3 flex-shrink-0 rounded-[3px]" />;
}

/* Map icon names from store to Lucide React components */
const ICON_MAP: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  folder: Folder,
  briefcase: Briefcase,
  sparkles: Sparkles,
  globe: Globe,
  heart: Heart,
  star: Star,
  book: BookOpen,
  books: BookOpen,
  compass: Compass,
  code: Code2,
  palette: Palette,
  radio: Radio,
  zap: Zap,
  settings: Settings,
  user: User,
  users: Users,
  calendar: Calendar,
  tag: Tag,
};

function SpaceIcon({ name, size = 14 }: { name: string; size?: number }) {
  const IconComponent = ICON_MAP[name.toLowerCase()] || Folder;
  return <IconComponent size={size} />;
}

/**
 * Left vertical workspace rail. Collapses to a 56px icon strip and expands to
 * a 205px drawer with labels (Ctrl+B / header button). The middle list scrolls
 * with the ultra-thin `.rail-scroll` scrollbar; header and footer stay pinned.
 */
export function Sidebar({
  snap,
  onRefresh,
  collapsed,
  onToggleCollapse,
  onApplySplit,
  profiles = [],
  activeProfileId = "default",
  theme,
  onThemeChange,
}: SidebarProps) {
  const [showSpaceCreator, setShowSpaceCreator] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");
  const [newSpaceIcon] = useState("folder");
  const [newSpaceColor, setNewSpaceColor] = useState("#6366f1");
  // Ctrl/Cmd + Left-Click multi-select (max 2 tabs) for the split picker.
  const [selectedTabIds, setSelectedTabIds] = useState<string[]>([]);

  /* snap is always non-null — App.tsx initializes DEFAULT_SNAPSHOT */
  if (!snap) {
    return (
      <aside
        className={`glass glass-static edge-light flex h-full shrink-0 flex-col overflow-hidden transition-all duration-200 ${
          collapsed ? "w-[56px] min-w-[56px]" : "w-[205px] min-w-[205px]"
        }`}
        style={noDrag}
      />
    );
  }

  const pinnedTabs = snap.tabs.filter((t) => t.pinned && t.space_id === snap.active_space_id);
  const regularTabs = snap.tabs.filter((t) => !t.pinned && t.space_id === snap.active_space_id);

  /**
   * Plain click activates the tab and clears any multi-selection; Ctrl/Cmd +
   * click toggles the tab in the selection (auto-pairing with the active tab
   * so one extra click immediately selects a split pair, capped at 2).
   */
  const handleTabClick = (e: React.MouseEvent, tabId: string) => {
    if (e.ctrlKey || e.metaKey) {
      setSelectedTabIds((prev) => {
        if (prev.includes(tabId)) return prev.filter((id) => id !== tabId);
        const base =
          prev.length === 0 && snap.active_tab_id && snap.active_tab_id !== tabId
            ? [snap.active_tab_id, tabId]
            : [...prev, tabId];
        return base.slice(-2);
      });
      return;
    }
    setSelectedTabIds([]);
    invoke("activate_tab", { tabId }).then(onRefresh).catch(console.error);
  };

  const applySelectionSplit = (orientation: SplitOrientation) => {
    if (selectedTabIds.length !== 2 || !onApplySplit) return;
    const secondary =
      selectedTabIds.find((id) => id !== snap.active_tab_id) ?? selectedTabIds[1];
    onApplySplit(secondary, orientation);
    setSelectedTabIds([]);
  };
  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];

  const handleCreateSpace = async () => {
    if (!newSpaceName.trim()) return;
    try {
      await invoke("create_space", { name: newSpaceName, icon: newSpaceIcon, color: newSpaceColor });
      setShowSpaceCreator(false);
      setNewSpaceName("");
      onRefresh();
    } catch (e) {
      console.error("Create space failed:", e);
    }
  };

  const handleCreateTab = () => {
    invoke("create_tab", { url: null, pinned: false }).then(onRefresh).catch(console.error);
  };

  // The creator form only fits in the expanded drawer, so collapse first.
  const openSpaceCreator = () => {
    if (collapsed) onToggleCollapse();
    setShowSpaceCreator(true);
  };

  return (
    <aside
      className={`glass glass-static edge-light relative z-20 flex h-full shrink-0 flex-col overflow-hidden py-2.5 transition-all duration-200 ${
        collapsed ? "w-[56px] min-w-[56px]" : "w-[205px] min-w-[205px]"
      }`}
      style={noDrag}
    >
      {/* ── Pinned header: expand / collapse toggle ── */}
      <div className={`shrink-0 ${collapsed ? "flex justify-center pb-2" : "flex items-center justify-between pb-2 pl-3 pr-2"}`}>
        {collapsed ? (
          <button
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            title={`Open / Expand Sidebar (${formatShortcut(["Mod", "B"])})`}
            className="icon-btn h-9 w-9 justify-center rounded-xl"
          >
            <ChevronRight size={15} />
          </button>
        ) : (
          <>
            <span className="mono pl-1.5 text-[10px] uppercase tracking-widest text-slate-400">Workspaces</span>
            <button
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title={`Collapse Sidebar (${formatShortcut(["Mod", "B"])})`}
              className="icon-btn h-7 w-7 min-w-7 justify-center rounded-lg"
            >
              <ChevronLeft size={14} />
            </button>
          </>
        )}
      </div>

      {/* ── Middle scrollable icon list (12px gaps, never squashed) ── */}
      <div
        className={`rail-scroll flex w-full flex-1 flex-col gap-3 overflow-y-auto px-2 py-1 ${
          collapsed ? "items-center" : "items-stretch"
        }`}
      >
        {/* Spaces */}
        {snap.spaces.map((space) => (
          <button
            key={space.id}
            onClick={() => invoke("switch_space", { spaceId: space.id }).then(onRefresh).catch(console.error)}
            aria-label={`Switch to ${space.name}`}
            aria-pressed={space.id === snap.active_space_id}
            title={space.name}
            className={`flex h-9 shrink-0 items-center rounded-xl border border-transparent transition-all duration-200 hover:bg-[var(--glass-hover)] ${
              collapsed ? "w-9 justify-center" : "w-full justify-start gap-2.5 px-2.5"
            }`}
            style={
              space.id === snap.active_space_id
                ? {
                    color: space.color,
                    backgroundColor: `color-mix(in srgb, ${space.color} 16%, transparent)`,
                    borderColor: `color-mix(in srgb, ${space.color} 45%, transparent)`,
                  }
                : undefined
            }
          >
            <SpaceIcon name={space.icon} />
            {!collapsed && <span className="truncate text-xs font-medium">{space.name}</span>}
          </button>
        ))}

        {/* Space creator (expanded drawer only) */}
        {!collapsed && showSpaceCreator && (
          <div className="glass-soft animate-rise shrink-0 space-y-2 rounded-xl p-2">
            <input
              type="text"
              placeholder="Space name"
              value={newSpaceName}
              onChange={(e) => setNewSpaceName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreateSpace();
                if (e.key === "Escape") setShowSpaceCreator(false);
              }}
              className="field"
              aria-label="Space name"
              autoFocus
            />
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={newSpaceColor}
                onChange={(e) => setNewSpaceColor(e.target.value)}
                className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                title="Accent colour"
                aria-label="Space accent colour"
              />
              <button
                onClick={handleCreateSpace}
                disabled={!newSpaceName.trim()}
                className="btn-accent h-7 flex-1 !text-[11px]"
              >
                Create
              </button>
            </div>
          </div>
        )}

        <div aria-hidden="true" className="h-px w-full shrink-0 bg-[var(--stroke-soft)]" />

        {/* Ctrl/Cmd+click split picker: shown while exactly 2 tabs are selected */}
        {selectedTabIds.length === 2 && (
          <div
            className="flex shrink-0 items-center gap-1 rounded-lg bg-[#8B92F6]/10 px-1.5 py-1"
            style={noDrag}
            role="toolbar"
            aria-label="Split selected tabs"
          >
            <span className="mono min-w-0 flex-1 truncate text-[9px] uppercase tracking-widest text-[#a5abff]">
              Split Selected (2)
            </span>
            <button
              onClick={() => applySelectionSplit("horizontal")}
              title="Side-by-Side (Left | Right)"
              aria-label="Split side-by-side"
              className="flex h-5 w-5 items-center justify-center rounded text-[#a5abff] transition-colors hover:bg-[#8B92F6]/25 hover:text-white"
            >
              <Columns2 size={11} />
            </button>
            <button
              onClick={() => applySelectionSplit("vertical")}
              title="Top-Bottom"
              aria-label="Split top-bottom"
              className="flex h-5 w-5 items-center justify-center rounded text-[#a5abff] transition-colors hover:bg-[#8B92F6]/25 hover:text-white"
            >
              <Rows2 size={11} />
            </button>
            <button
              onClick={() => setSelectedTabIds([])}
              title="Clear selection"
              aria-label="Clear selection"
              className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
            >
              <X size={10} />
            </button>
          </div>
        )}

        {/* Pinned tabs */}
        {pinnedTabs.map((tab) => (
          <div
            key={tab.id}
            className={`group relative flex shrink-0 items-center ${collapsed ? "h-9 w-9" : "h-9 w-full"} ${tab.isSleeping ? "opacity-55" : ""}`}
          >
            <button
              onClick={(e) => handleTabClick(e, tab.id)}
              aria-label={tab.title}
              aria-current={tab.is_active ? "page" : undefined}
              title={`${tab.title} — Ctrl+click to multi-select for split`}
              className={`flex h-9 items-center rounded-xl transition-colors duration-200 ${
                collapsed ? "w-9 justify-center" : "min-w-0 flex-1 justify-start gap-2.5 px-2.5"
              } ${
                tab.is_active
                  ? "bg-[var(--glass)] text-[var(--text-primary)] shadow-[inset_0_0_0_1px_var(--stroke)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--glass-hover)]"
              } ${selectedTabIds.includes(tab.id) ? "bg-[#8B92F6]/20 ring-1 ring-[#8B92F6]" : ""}`}
            >
              {tab.isSleeping ? <Moon size={12} aria-hidden="true" /> : <TabFavicon url={tab.url} />}
              {!collapsed && <span className="truncate text-xs font-medium">{tab.title || "Untitled"}</span>}
            </button>
            {selectedTabIds.includes(tab.id) && (
              <span className="mono pointer-events-none absolute -right-0.5 -top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#8B92F6] text-[8px] font-bold text-white">
                {selectedTabIds.indexOf(tab.id) + 1}
              </span>
            )}
            {!collapsed && (
              <button
                onClick={() => invoke("set_tab_pinned", { tabId: tab.id, pinned: false }).then(onRefresh).catch(console.error)}
                aria-label={`Unpin ${tab.title}`}
                title="Unpin"
                className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)] group-hover:opacity-100 focus-visible:opacity-100"
              >
                <X size={10} />
              </button>
            )}
          </div>
        ))}

        {/* Workspace tabs */}
        {regularTabs.map((tab) => (
          <div
            key={tab.id}
            className={`group relative flex shrink-0 items-center ${collapsed ? "h-9 w-9" : "h-9 w-full"} ${tab.isSleeping ? "opacity-55" : ""}`}
          >
            <button
              onClick={(e) => handleTabClick(e, tab.id)}
              aria-label={tab.title}
              aria-current={tab.is_active ? "page" : undefined}
              title={`${tab.title} — Ctrl+click to multi-select for split`}
              className={`flex h-9 items-center rounded-xl transition-colors duration-200 ${
                collapsed ? "w-9 justify-center" : "min-w-0 flex-1 justify-start gap-2.5 px-2.5"
              } ${
                tab.is_active
                  ? "bg-[var(--glass)] text-[var(--text-primary)] shadow-[inset_0_0_0_1px_var(--stroke)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--glass-hover)]"
              } ${selectedTabIds.includes(tab.id) ? "bg-[#8B92F6]/20 ring-1 ring-[#8B92F6]" : ""}`}
            >
              {tab.isSleeping ? <Moon size={12} aria-hidden="true" /> : <TabFavicon url={tab.url} />}
              {!collapsed && <span className="truncate text-xs font-medium">{tab.title || "Untitled"}</span>}
            </button>
            {selectedTabIds.includes(tab.id) && (
              <span className="mono pointer-events-none absolute -right-0.5 -top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#8B92F6] text-[8px] font-bold text-white">
                {selectedTabIds.indexOf(tab.id) + 1}
              </span>
            )}
            {!collapsed && (
              <div className="flex flex-shrink-0 items-center gap-0.5 pr-0.5 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100">
                <button
                  onClick={() => invoke("set_split_tabs", { secondaryTabId: tab.is_active ? null : tab.id }).then(onRefresh).catch(console.error)}
                  aria-label={`Toggle split view for ${tab.title}`}
                  title="Split"
                  className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                >
                  <SplitSquareHorizontal size={10} />
                </button>
                <button
                  onClick={() => invoke("set_tab_pinned", { tabId: tab.id, pinned: true }).then(onRefresh).catch(console.error)}
                  aria-label={`Pin ${tab.title}`}
                  title="Pin"
                  className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                >
                  <Pin size={10} />
                </button>
                <button
                  onClick={() => invoke("sleep_tab", { label: `tab-${tab.id}` }).then(onRefresh).catch(console.error)}
                  disabled={tab.is_active}
                  aria-label={`Sleep ${tab.title}`}
                  title={tab.is_active ? "Switch to another tab to hibernate this one" : "Sleep — free RAM, keep the tab"}
                  className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <Moon size={10} />
                </button>
                <button
                  onClick={() => invoke("close_tab", { tabId: tab.id }).then(onRefresh).catch(console.error)}
                  aria-label={`Close ${tab.title}`}
                  title="Close"
                  className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-rose-500/20 hover:text-rose-400"
                >
                  <X size={10} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* ── Pinned footer: New Space, New Tab, profile ── */}
      <div className={`shrink-0 space-y-2 ${collapsed ? "px-2 pb-0.5 pt-2" : "border-t border-[var(--stroke-soft)] px-2 pb-1 pt-2"}`}>
        <button
          onClick={openSpaceCreator}
          aria-label="New space"
          title="New space"
          className={`flex h-9 shrink-0 items-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)] ${
            collapsed ? "mx-auto w-9 justify-center" : "w-full justify-start gap-2.5 px-2.5"
          }`}
        >
          <Plus size={13} />
          {!collapsed && <span className="truncate text-xs font-medium">New Space</span>}
        </button>

        <button
          onClick={handleCreateTab}
          aria-label="New tab"
          title={`New tab (${formatShortcut(["Mod", "T"])})`}
          className={`flex h-9 shrink-0 items-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)] ${
            collapsed ? "mx-auto w-9 justify-center" : "w-full justify-start gap-2.5 px-2.5"
          }`}
        >
          <Plus size={13} />
          {!collapsed && (
            <>
              <span className="truncate text-xs font-medium">New Tab</span>
              <ShortcutBadge keys={["Mod", "T"]} className="ml-auto" />
            </>
          )}
        </button>

        {collapsed ? (
          <div
            className="mx-auto flex h-7 w-7 items-center justify-center rounded-full border border-[var(--stroke)]"
            title={activeProfile?.name ?? "Default"}
          >
            <span
              className="h-3.5 w-3.5 rounded-full"
              style={{ backgroundColor: activeProfile?.accent_color ?? "var(--accent)" }}
            />
          </div>
        ) : (
          <>
            <ProfileSwitcher
              profiles={profiles}
              activeProfileId={activeProfileId}
              onSwitch={(pid) => invoke("switch_profile", { profileId: pid }).then(onRefresh).catch(console.error)}
              onCreateNew={() => {
                const name = `Profile ${profiles.length + 1}`;
                invoke("create_profile", { name, accentColor: "#6366f1" })
                  .then(() => onRefresh())
                  .catch(console.error);
              }}
            />

            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5" role="group" aria-label="Theme">
                {THEMES.map((option) => (
                  <button
                    key={option.id}
                    onClick={() => onThemeChange(option.id)}
                    data-active={theme === option.id}
                    className="theme-dot"
                    style={{
                      background: `linear-gradient(135deg, ${option.swatches[0]} 0%, ${option.swatches[1]} 62%, ${option.swatches[2]} 100%)`,
                    }}
                    aria-label={`${option.label} theme`}
                    aria-pressed={theme === option.id}
                    title={option.label}
                  />
                ))}
              </div>
              <span className="flex items-center gap-1.5 text-[9.5px] text-[var(--text-muted)]">
                <span className="status-dot" aria-hidden="true" />
                Local
              </span>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}