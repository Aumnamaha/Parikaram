import { useState } from "react";
import type { CSSProperties } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Pin,
  Moon,
  X,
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
  Info,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { BrowserSnapshot } from "../types/browser";
import { ProfileSwitcher } from "./ProfileSwitcher";
import type { ProfileRecord } from "../types/store";
import type { DragRegionStyle } from "../types/style";
import { getFavicon, getHost } from "../lib/url";
import { isStartUrl } from "../lib/start-page";
import { THEMES, type ThemeId } from "../lib/theme";
import { formatShortcut } from "../utils/shortcuts";
import { ShortcutBadge } from "./ShortcutBadge";
import { AboutModal, ParikaramLogo } from "./ParikaramLogo";

interface SidebarProps {
  snap: BrowserSnapshot | null;
  onRefresh: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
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

/** Human label for a tab's second line. */
function tabSubtitle(url: string): string {
  if (isStartUrl(url)) return "start canvas";
  return getHost(url) || "new tab";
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

function SpaceIcon({ name, size = 12 }: { name: string; size?: number }) {
  const IconComponent = ICON_MAP[name.toLowerCase()] || Folder;
  return <IconComponent size={size} />;
}

export function Sidebar({
  snap,
  onRefresh,
  collapsed,
  onToggleCollapse,
  profiles = [],
  activeProfileId = "default",
  theme,
  onThemeChange,
}: SidebarProps) {
  const [showSpaceCreator, setShowSpaceCreator] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");
  const [aboutOpen, setAboutOpen] = useState(false);
  const [newSpaceIcon] = useState("folder");
  const [newSpaceColor, setNewSpaceColor] = useState("#6366f1");

  /* snap is always non-null — App.tsx initializes DEFAULT_SNAPSHOT */
  if (!snap) {
    return (
      <aside className={`glass glass-static edge-light flex h-full flex-col ${collapsed ? "w-[64px]" : "w-[264px]"}`}>
        {!collapsed && <span className="p-3 text-xs text-[var(--text-muted)]">Parikaram</span>}
      </aside>
    );
  }

  const pinnedTabs = snap.tabs.filter((t) => t.pinned && t.space_id === snap.active_space_id);
  const regularTabs = snap.tabs.filter((t) => !t.pinned && t.space_id === snap.active_space_id);
  const activeSpace = snap.spaces.find((s) => s.id === snap.active_space_id);
  const accent = activeSpace?.color ?? "var(--accent)";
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

  /* ── Collapsed rail ───────────────────────────────────────── */
  if (collapsed) {
    return (
      <aside className="glass glass-static edge-light flex w-[64px] shrink-0 flex-col items-center overflow-hidden py-2.5" style={noDrag}>
        <button
          onClick={onToggleCollapse}
          aria-label="Expand sidebar"
          title={`Expand sidebar (${formatShortcut(["Mod", "B"])})`}
          className="icon-btn mb-2 h-8 w-8"
        >
          <ChevronRight size={14} />
        </button>

        <div className="flex flex-col items-center gap-1.5 py-1">
          {snap.spaces.map((space) => (
            <button
              key={space.id}
              onClick={() => invoke("switch_space", { spaceId: space.id }).then(onRefresh).catch(console.error)}
              aria-label={`Switch to ${space.name}`}
              aria-pressed={space.id === snap.active_space_id}
              title={space.name}
              className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-transparent transition-all duration-200 hover:bg-[var(--glass-hover)]"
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
              <SpaceIcon name={space.icon} size={14} />
            </button>
          ))}
          <button
            onClick={() => setShowSpaceCreator(true)}
            aria-label="New space"
            title="New space"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
          >
            <Plus size={13} />
          </button>
        </div>

        <div className="my-2 h-px w-6 bg-[var(--stroke-soft)]" />

        <div className="flex flex-1 flex-col items-center gap-1 overflow-y-auto">
          {regularTabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => invoke("activate_tab", { tabId: tab.id }).then(onRefresh).catch(console.error)}
              aria-label={tab.title}
              aria-current={tab.is_active ? "page" : undefined}
              title={tab.title}
              className={`flex h-8 w-8 items-center justify-center rounded-[10px] transition-colors duration-200 ${
                tab.is_active
                  ? "bg-[var(--glass)] text-[var(--text-primary)] shadow-[inset_0_0_0_1px_var(--stroke)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--glass-hover)]"
              } ${tab.isSleeping ? "opacity-50" : ""}`}
            >
              <TabFavicon url={tab.url} />
            </button>
          ))}
        </div>

        <button
          onClick={handleCreateTab}
          aria-label="New tab"
          title={`New tab (${formatShortcut(["Mod", "T"])})`}
          className="mt-2 flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--glass-quiet)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
        >
          <Plus size={15} />
        </button>

        <div className="mt-2 flex h-7 w-7 items-center justify-center rounded-full border border-[var(--stroke)]" title={activeProfile?.name ?? "Default"}>
          <span
            className="h-3.5 w-3.5 rounded-full"
            style={{ backgroundColor: activeProfile?.accent_color ?? "var(--accent)" }}
          />
        </div>
      </aside>
    );
  }

  /* ── Expanded panel ───────────────────────────────────────── */
  return (
    <aside className="glass glass-static edge-light flex w-[264px] shrink-0 flex-col overflow-hidden" style={noDrag}>
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 pb-2 pt-3">
        <div className="flex items-center gap-2">
          <ParikaramLogo size="sm" variant="dark" />
          <span className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[var(--text-secondary)]">
            Parikaram
          </span>
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: accent, boxShadow: `0 0 10px ${activeSpace?.color ?? "var(--accent)"}` }}
          />
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setAboutOpen(true)}
            aria-label="About Parikaram"
            title="About Parikaram"
            className="icon-btn h-6 min-w-6"
          >
            <Info size={13} />
          </button>
          <button
            onClick={onToggleCollapse}
            aria-label="Collapse sidebar"
            title={`Collapse sidebar (${formatShortcut(["Mod", "B"])})`}
            className="icon-btn h-6 min-w-6"
          >
            <ChevronLeft size={14} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 pb-2">
        {/* ── Spaces ── */}
        <section className="pt-1.5">
          <div className="flex items-center justify-between px-1.5 pb-1.5">
            <span className="text-[9px] font-semibold uppercase tracking-[0.22em] text-[var(--text-muted)]">
              Spaces
            </span>
            <button
              onClick={() => setShowSpaceCreator((p) => !p)}
              aria-label="New space"
              aria-expanded={showSpaceCreator}
              title="New space"
              className="flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
            >
              <Plus size={12} />
            </button>
          </div>

          <div className="flex flex-wrap gap-1">
            {snap.spaces.map((space) => (
              <button
                key={space.id}
                onClick={() => invoke("switch_space", { spaceId: space.id }).then(onRefresh).catch(console.error)}
                data-active={space.id === snap.active_space_id}
                className="space-chip"
                style={{ "--space-color": space.color } as CSSProperties}
                aria-pressed={space.id === snap.active_space_id}
                title={`${space.name} space`}
              >
                <SpaceIcon name={space.icon} />
                <span className="truncate">{space.name}</span>
              </button>
            ))}
          </div>

          {showSpaceCreator && (
            <div className="glass-soft animate-rise mt-2 space-y-2 p-2">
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
        </section>

        {/* ── Pinned ── */}
        {pinnedTabs.length > 0 && (
          <section className="pt-3">
            <span className="block px-1.5 pb-1.5 text-[9px] font-semibold uppercase tracking-[0.22em] text-[var(--text-muted)]">
              Pinned
            </span>
            <div className="flex flex-wrap gap-1">
              {pinnedTabs.map((tab) => (
                <div
                  key={tab.id}
                  className={`group flex max-w-full items-center gap-1.5 rounded-lg border border-[var(--stroke-soft)] bg-[var(--glass-quiet)] px-1.5 py-1 text-[10.5px] text-[var(--text-secondary)] transition-colors hover:border-[var(--stroke)] hover:text-[var(--text-primary)] ${tab.isSleeping ? "opacity-55" : ""}`}
                >
                  <button
                    onClick={() => invoke("activate_tab", { tabId: tab.id }).then(onRefresh).catch(console.error)}
                    className="flex min-w-0 items-center gap-1.5"
                    title={tab.isSleeping ? `${tab.title} (sleeping)` : tab.title}
                  >
                    {tab.isSleeping ? <Moon size={10} aria-hidden="true" /> : <TabFavicon url={tab.url} />}
                    <span className="max-w-24 truncate">{tab.title}</span>
                  </button>
                  <button
                    onClick={() => invoke("set_tab_pinned", { tabId: tab.id, pinned: false }).then(onRefresh).catch(console.error)}
                    aria-label={`Unpin ${tab.title}`}
                    title="Unpin"
                    className="opacity-0 transition-opacity group-hover:opacity-70 hover:!opacity-100 focus-visible:opacity-100"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── Workspace tabs ── */}
        <section className="pt-3">
          <div className="flex items-center justify-between px-1.5 pb-1.5">
            <span className="text-[9px] font-semibold uppercase tracking-[0.22em] text-[var(--text-muted)]">
              Workspace
            </span>
            <span className="mono text-[9px] text-[var(--text-muted)]">{regularTabs.length}</span>
          </div>

          <div className="space-y-0.5">
            {regularTabs.map((tab) => (
              <div
                key={tab.id}
                data-active={tab.is_active}
                data-sleeping={tab.isSleeping}
                className={`tab-card group ${tab.isSleeping ? "opacity-55" : ""}`}
                style={{ "--tab-accent": accent } as CSSProperties}
              >
                {tab.isSleeping ? (
                  <span
                    className="flex h-3 w-3 flex-shrink-0 items-center justify-center text-[var(--text-muted)]"
                    title="Sleeping — wakes instantly on click"
                  >
                    <Moon size={10} />
                  </span>
                ) : (
                  <TabFavicon url={tab.url} />
                )}
                <button
                  onClick={() => invoke("activate_tab", { tabId: tab.id }).then(onRefresh).catch(console.error)}
                  aria-current={tab.is_active ? "page" : undefined}
                  className="min-w-0 flex-1 text-left"
                >
                  <span
                    className={`block truncate text-[11.5px] ${
                      tab.is_active ? "font-medium text-[var(--text-primary)]" : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {tab.title || "Untitled"}
                  </span>
                  <span className="mono block truncate text-[9px] text-[var(--text-muted)]">
                    {tab.isSleeping ? "sleeping" : tabSubtitle(tab.url)}
                  </span>
                </button>

                <div className="flex flex-shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100">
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
              </div>
            ))}
          </div>

          <button
            onClick={handleCreateTab}
            className="group mt-1.5 flex w-full items-center gap-2 rounded-[10px] border border-dashed border-[var(--stroke)] bg-transparent px-2.5 py-2 text-[11px] font-medium text-[var(--text-muted)] transition-all duration-200 hover:border-[color-mix(in_srgb,var(--accent)_45%,transparent)] hover:bg-[var(--glass-quiet)] hover:text-[var(--text-primary)]"
          >
            <Plus size={12} />
            <span>New Tab</span>
            <ShortcutBadge keys={["Mod", "T"]} className="ml-auto" />
          </button>
        </section>
      </div>

      {/* ── Footer: profile, theme, status ── */}
      <div className="space-y-2 border-t border-[var(--stroke-soft)] px-2.5 py-2">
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
      </div>

      {aboutOpen && <AboutModal onClose={() => setAboutOpen(false)} />}
    </aside>
  );
}
