import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  MoreHorizontal,
  Paintbrush,
  Pencil,
  Plus,
  Moon,
  Rows2,
  Trash2,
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
import { canDeleteSpace, type SidebarDensity } from "../lib/settings";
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
  /** Sidebar rail density (Settings → Appearance, v0.3.25). */
  density?: SidebarDensity;
  /** Reloads the profile list after create/rename/style/delete in the popover. */
  onProfilesChanged?: () => void;
}

/* Custom Space context menu palette (v0.3.25): 6 clean icons + 6 accents. */
const SPACE_MENU_ICONS = ["folder", "globe", "code", "book", "star", "zap"] as const;
const SPACE_MENU_COLORS = ["#6366f1", "#22d3ee", "#34d399", "#f59e0b", "#fb7185", "#a855f7"] as const;

interface SpaceMenuState {
  spaceId: string;
  x: number;
  y: number;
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
  density = "comfortable",
  onProfilesChanged,
}: SidebarProps) {
  const [showSpaceCreator, setShowSpaceCreator] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");
  const [newSpaceIcon] = useState("folder");
  const [newSpaceColor, setNewSpaceColor] = useState("#6366f1");
  // Ctrl/Cmd + Left-Click multi-select (max 2 tabs) for the split picker.
  const [selectedTabIds, setSelectedTabIds] = useState<string[]>([]);
  // Custom Space management (v0.3.25): context menu, inline rename, style panel.
  const [spaceMenu, setSpaceMenu] = useState<SpaceMenuState | null>(null);
  const [renamingSpaceId, setRenamingSpaceId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [customizeSpaceId, setCustomizeSpaceId] = useState<string | null>(null);

  // Dismiss the Space context menu on outside click or Escape.
  useEffect(() => {
    if (!spaceMenu && !renamingSpaceId && !customizeSpaceId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSpaceMenu(null);
        setRenamingSpaceId(null);
        setCustomizeSpaceId(null);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest("[data-space-menu]")) setSpaceMenu(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [spaceMenu, renamingSpaceId, customizeSpaceId]);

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

  /* ── Custom Space management handlers (v0.3.25) ── */
  const startSpaceRename = (spaceId: string, currentName: string) => {
    setSpaceMenu(null);
    setRenameDraft(currentName);
    setRenamingSpaceId(spaceId);
  };

  const commitSpaceRename = async (spaceId: string) => {
    const name = renameDraft.trim();
    setRenamingSpaceId(null);
    if (!name) return;
    try {
      await invoke("rename_space", { spaceId, name });
      onRefresh();
    } catch (e) {
      console.error("Rename space failed:", e);
    }
  };

  const openSpaceMenu = (e: React.MouseEvent, spaceId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setSpaceMenu({ spaceId, x: e.clientX, y: e.clientY });
  };

  const applySpaceStyle = async (spaceId: string, icon: string, color: string) => {
    try {
      await invoke("update_space_style", { spaceId, icon, color });
      onRefresh();
    } catch (e) {
      console.error("Update space style failed:", e);
    }
  };

  const deleteSpaceById = async (spaceId: string) => {
    const guard = canDeleteSpace(snap.spaces.length);
    if (guard) {
      console.error(guard);
      return;
    }
    setSpaceMenu(null);
    setCustomizeSpaceId(null);
    try {
      await invoke("delete_space", { spaceId });
      onRefresh();
    } catch (e) {
      console.error("Delete space failed:", e);
    }
  };

  // The creator form only fits in the expanded drawer, so collapse first.
  const openSpaceCreator = () => {
    if (collapsed) onToggleCollapse();
    setShowSpaceCreator(true);
  };

  return (
    <aside
      className={`glass glass-static edge-light relative z-20 flex h-full shrink-0 flex-col overflow-hidden py-2.5 transition-all duration-200 ${
        collapsed ? "w-[56px] min-w-[56px]" : density === "compact" ? "w-[180px] min-w-[180px]" : "w-[205px] min-w-[205px]"
      }`}
      style={noDrag}
      // The native WebView2 context menu must never appear on sidebar items.
      onContextMenu={(e) => e.preventDefault()}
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
        className={`rail-scroll flex w-full flex-1 overflow-y-auto px-2 py-1 ${
          density === "compact" ? "gap-2" : "gap-3"
        } ${collapsed ? "items-center" : "items-stretch"}`}
      >
        {/* Spaces (right-click / double-click / ••• opens the custom Space menu) */}
        {snap.spaces.map((space) => (
          <div key={space.id} className={`shrink-0 ${collapsed ? "" : "group/space relative"}`} data-space-menu>
            {renamingSpaceId === space.id ? (
              <input
                type="text"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void commitSpaceRename(space.id);
                  if (e.key === "Escape") setRenamingSpaceId(null);
                }}
                aria-label={`Rename ${space.name}`}
                title="Enter to save · Esc to cancel"
                className={`field !h-9 !text-xs ${collapsed ? "w-9 !px-1.5" : "w-full"}`}
                autoFocus
              />
            ) : (
              <button
                onClick={() => invoke("switch_space", { spaceId: space.id }).then(onRefresh).catch(console.error)}
                onDoubleClick={() => startSpaceRename(space.id, space.name)}
                onContextMenu={(e) => openSpaceMenu(e, space.id)}
                aria-label={`Switch to ${space.name}`}
                aria-pressed={space.id === snap.active_space_id}
                title={collapsed ? space.name : `${space.name} — right-click or double-click to manage`}
                className={`flex h-9 shrink-0 items-center rounded-xl border border-transparent transition-all duration-200 hover:bg-[var(--glass-hover)] ${
                  collapsed ? "w-9 justify-center" : `w-full justify-start gap-2.5 px-2.5 ${customizeSpaceId === space.id || renamingSpaceId === space.id ? "pr-8" : ""}`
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
            )}
            {!collapsed && renamingSpaceId !== space.id && (
              <button
                onClick={(e) => openSpaceMenu(e, space.id)}
                aria-label={`Manage ${space.name}`}
                title={`Manage ${space.name}`}
                className="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)] focus-visible:opacity-100 group-hover/space:opacity-100"
              >
                <MoreHorizontal size={12} />
              </button>
            )}
            {customizeSpaceId === space.id && (
              <div className="glass-soft animate-rise mt-1.5 space-y-2 rounded-xl p-2" data-space-menu>
                <div className="flex items-center gap-1">
                  {SPACE_MENU_ICONS.map((icon) => (
                    <button
                      key={icon}
                      onClick={() => void applySpaceStyle(space.id, icon, space.color)}
                      aria-label={`Use ${icon} icon`}
                      title={icon}
                      className={`flex h-6 w-6 items-center justify-center rounded-lg transition-colors hover:bg-[var(--glass-hover)] ${
                        space.icon === icon ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "text-[var(--text-secondary)]"
                      }`}
                    >
                      <SpaceIcon name={icon} size={12} />
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  {SPACE_MENU_COLORS.map((color) => (
                    <button
                      key={color}
                      onClick={() => void applySpaceStyle(space.id, space.icon, color)}
                      aria-label={`Use accent ${color}`}
                      title={color}
                      className={`h-[18px] w-[18px] rounded-full border transition-transform hover:scale-110 ${
                        space.color.toLowerCase() === color ? "border-white/70 ring-1 ring-white/40" : "border-white/15"
                      }`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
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
                  .then(() => onProfilesChanged?.())
                  .catch(console.error);
              }}
              onProfilesChanged={onProfilesChanged}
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

      {/* ── Custom glass Space context menu (replaces the native WebView2 menu) ── */}
      {spaceMenu &&
        (() => {
          const space = snap.spaces.find((s) => s.id === spaceMenu.spaceId);
          if (!space) return null;
          const soleSpace = snap.spaces.length <= 1;
          return (
            <div
              data-space-menu
              role="menu"
              aria-label={`Actions for ${space.name}`}
              className="glass edge-light animate-rise fixed z-[90] w-48 overflow-hidden rounded-xl border border-white/10 py-1 shadow-2xl"
              style={{
                left: Math.min(spaceMenu.x, window.innerWidth - 200),
                top: Math.min(spaceMenu.y, window.innerHeight - 150),
                WebkitAppRegion: "no-drag",
              } as DragRegionStyle}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                role="menuitem"
                onClick={() => startSpaceRename(space.id, space.name)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-quiet)] hover:text-[var(--text-primary)]"
              >
                <Pencil size={11} /> Rename Space
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setSpaceMenu(null);
                  setCustomizeSpaceId(customizeSpaceId === space.id ? null : space.id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-quiet)] hover:text-[var(--text-primary)]"
              >
                <Paintbrush size={11} /> Customize Icon &amp; Accent
              </button>
              <div className="my-1 h-px bg-[var(--stroke-soft)]" aria-hidden="true" />
              <button
                role="menuitem"
                disabled={soleSpace}
                title={soleSpace ? "Cannot delete the only remaining Space" : "Delete this Space and its tabs"}
                onClick={() => void deleteSpaceById(space.id)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11.5px] text-rose-300 transition-colors hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <Trash2 size={11} /> Delete Space
              </button>
            </div>
          );
        })()}
    </aside>
  );
}