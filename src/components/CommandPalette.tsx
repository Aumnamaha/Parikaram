import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Search,
  Globe,
  Folder,
  Monitor,
  SplitSquareHorizontal,
  Sparkles,
  Layers,
  Moon,
  Clock,
  Maximize2,
  PanelLeft,
  Plus,
  Palette,
  Check,
} from "lucide-react";
import type { BrowserSnapshot } from "../types/browser";
import type { HistoryEntry, BookmarkEntry } from "../types/store";
import { getHost } from "../lib/url";
import { isStartUrl } from "../lib/start-page";
import { fuzzyScore } from "../lib/fuzzy";
import { isThemeId, THEMES, type ThemeId } from "../lib/theme";
import { ShortcutBadge } from "./ShortcutBadge";

interface CommandPaletteProps {
  snap: BrowserSnapshot | null;
  workMode: boolean;
  zenMode: boolean;
  theme: ThemeId;
  onRefresh: () => void;
  onClose: () => void;
  onToggleAiSidebar: () => void;
  onToggleWorkMode: () => void;
  onToggleZen: () => void;
  onToggleSidebar: () => void;
  onThemeChange: (theme: ThemeId) => void;
}

type Group = "Go" | "Actions" | "Tabs" | "Spaces" | "History" | "Bookmarks";

type ActionType =
  | "navigateNew"
  | "navigateActive"
  | "switchTab"
  | "switchSpace"
  | "splitView"
  | "toggleAiSidebar"
  | "askAiPage"
  | "toggleWorkMode"
  | "toggleZen"
  | "toggleSidebar"
  | "sleepTab"
  | "setTheme"
  | "createTab"
  | "createSpace";

interface ActionItem {
  id: string;
  group: Group;
  label: string;
  subtitle?: string;
  shortcut?: string[];
  icon: React.ReactNode;
  actionType: ActionType;
  payload?: string;
  /** Extra searchable words that should not be shown. */
  keywords?: string;
}

const GROUP_ORDER: Group[] = ["Go", "Actions", "Tabs", "Spaces", "History", "Bookmarks"];

export function CommandPalette({
  snap,
  workMode,
  zenMode,
  theme,
  onRefresh,
  onClose,
  onToggleAiSidebar,
  onToggleWorkMode,
  onToggleZen,
  onToggleSidebar,
  onThemeChange,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [historyResults, setHistoryResults] = useState<HistoryEntry[]>([]);
  const [bookmarkResults, setBookmarkResults] = useState<BookmarkEntry[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Debounced lookups; both are cleared when the query is emptied.
  useEffect(() => {
    const trimmed = query.trim();
    const timer = window.setTimeout(() => {
      if (!trimmed) {
        setHistoryResults([]);
        setBookmarkResults([]);
        return;
      }
      invoke("search_history", { query: trimmed, limit: 5 })
        .then((r) => setHistoryResults(r as HistoryEntry[]))
        .catch(() => setHistoryResults([]));
      invoke("list_bookmarks")
        .then((r) => {
          const lower = trimmed.toLowerCase();
          setBookmarkResults(
            (r as BookmarkEntry[])
              .filter((b) => b.title.toLowerCase().includes(lower) || b.url.toLowerCase().includes(lower))
              .slice(0, 5),
          );
        })
        .catch(() => setBookmarkResults([]));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [query]);

  const items = useMemo<ActionItem[]>(() => {
    if (!snap) return [];
    const trimmed = query.trim();
    const lower = trimmed.toLowerCase();
    const activeTab = snap.tabs.find((t) => t.id === snap.active_tab_id) ?? null;

    const raw: ActionItem[] = [];

    if (trimmed) {
      const isUrl = !trimmed.includes(" ") && trimmed.includes(".");
      raw.push({
        id: "nav-new",
        group: "Go",
        label: `Open “${trimmed}” in a new tab`,
        subtitle: isUrl ? "URL" : "Search the web",
        icon: <Globe size={14} />,
        actionType: "navigateNew",
        payload: trimmed,
        keywords: "open url search new tab",
      });
      if (activeTab) {
        raw.push({
          id: "nav-active",
          group: "Go",
          label: `Go to “${trimmed}” in this tab`,
          subtitle: isUrl ? "URL" : "Search the web",
          icon: <Monitor size={14} />,
          actionType: "navigateActive",
          payload: trimmed,
          keywords: "navigate current tab",
        });
      }
    }

    raw.push(
      {
        id: "zen-toggle",
        group: "Actions",
        label: zenMode ? "Exit Zen Mode" : "Enter Zen Mode",
        subtitle: zenMode ? "Restore the chrome" : "Hide all chrome, keep the page",
        shortcut: ["Mod", "\\"],
        icon: <Maximize2 size={14} />,
        actionType: "toggleZen",
        keywords: "zen fullscreen immersive focus",
      },
      {
        id: "sidebar-toggle",
        group: "Actions",
        label: "Toggle Sidebar",
        subtitle: "Collapse or expand the workspace rail",
        shortcut: ["Mod", "B"],
        icon: <PanelLeft size={14} />,
        actionType: "toggleSidebar",
        keywords: "sidebar collapse rail spaces",
      },
      {
        id: "split-toggle",
        group: "Actions",
        label: snap.split_tab_id ? "Close Split View" : "Toggle Split View",
        subtitle: snap.split_tab_id ? "Return to a single pane" : "View two tabs side by side",
        shortcut: snap.split_tab_id ? undefined : ["Shift", "Mod", "\\"],
        icon: <SplitSquareHorizontal size={14} />,
        actionType: "splitView",
        keywords: "split dual pane side",
      },
      {
        id: "new-tab",
        group: "Actions",
        label: "New Tab",
        subtitle: "Open the spatial start canvas",
        shortcut: ["Mod", "T"],
        icon: <Plus size={14} />,
        actionType: "createTab",
        keywords: "create tab new",
      },
      {
        id: "new-space",
        group: "Actions",
        label: "New Space",
        subtitle: "Create a fresh ambient workspace",
        icon: <Folder size={14} />,
        actionType: "createSpace",
        keywords: "create space workspace",
      },
      {
        id: "canvas-toggle",
        group: "Actions",
        label: workMode ? "Switch to Browser Mode" : "Switch to Spatial Work Canvas",
        subtitle: workMode ? "Return to tabbed browsing" : "Infinite canvas with AI cards",
        shortcut: ["Shift", "Mod", "W"],
        icon: <Layers size={14} />,
        actionType: "toggleWorkMode",
        keywords: "canvas spatial work",
      },
      {
        id: "ai-toggle",
        group: "Actions",
        label: "Toggle Neural Copilot",
        subtitle: "Slide over the Parikaram Neural drawer",
        shortcut: ["Mod", "E"],
        icon: <Sparkles size={14} />,
        actionType: "toggleAiSidebar",
        keywords: "ai assistant copilot neural",
      },
    );

    if (activeTab && !isStartUrl(activeTab.url)) {
      raw.push({
        id: "sleep-tab",
        group: "Actions",
        label: "Sleep This Tab",
        subtitle: `Hibernate ${getHost(activeTab.url) || "the current page"} and free its memory`,
        icon: <Moon size={14} />,
        actionType: "sleepTab",
        keywords: "sleep hibernate suspend discard memory ram idle tab",
      });
    }

    if (activeTab) {
      raw.push({
        id: "ai-ask",
        group: "Actions",
        label: "Ask Neural About This Page",
        subtitle: `Attach ${getHost(activeTab.url) || "the current tab"} as context`,
        icon: <Sparkles size={14} />,
        actionType: "askAiPage",
        keywords: "ai page context summarize",
      });
    }

    for (const option of THEMES) {
      raw.push({
        id: `theme-${option.id}`,
        group: "Actions",
        label: `Theme: ${option.label}`,
        subtitle: theme === option.id ? "Current theme" : option.hint,
        icon: theme === option.id ? <Check size={14} /> : <Palette size={14} />,
        actionType: "setTheme",
        payload: option.id,
        keywords: "theme appearance colours",
      });
    }

    for (const tab of snap.tabs) {
      const spaceName = snap.spaces.find((s) => s.id === tab.space_id)?.name;
      raw.push({
        id: `tab-${tab.id}`,
        group: "Tabs",
        label: tab.title || "Untitled",
        subtitle: `${getHost(tab.url)}${tab.space_id === snap.active_space_id ? "" : ` · ${spaceName ?? "Other space"}`}`,
        icon: <Monitor size={14} />,
        actionType: "switchTab",
        payload: tab.id,
        keywords: tab.url,
      });
    }

    for (const space of snap.spaces) {
      const count = snap.tabs.filter((t) => t.space_id === space.id).length;
      raw.push({
        id: `space-${space.id}`,
        group: "Spaces",
        label: `Switch to ${space.name}`,
        subtitle: `${count} ${count === 1 ? "tab" : "tabs"}`,
        icon: <Folder size={14} />,
        actionType: "switchSpace",
        payload: space.id,
        keywords: "space workspace",
      });
    }

    for (const h of historyResults) {
      raw.push({
        id: `history-${h.id}`,
        group: "History",
        label: h.title || h.url,
        subtitle: h.url,
        icon: <Clock size={14} />,
        actionType: "navigateActive",
        payload: h.url,
        keywords: "history visit",
      });
    }

    for (const b of bookmarkResults) {
      raw.push({
        id: `bookmark-${b.id}`,
        group: "Bookmarks",
        label: b.title || b.url,
        subtitle: b.url,
        icon: <Globe size={14} />,
        actionType: "navigateNew",
        payload: b.url,
        keywords: "bookmark saved",
      });
    }

    const score = (item: ActionItem) => fuzzyScore(`${item.label} ${item.subtitle ?? ""} ${item.keywords ?? ""}`, lower);

    const filtered = lower ? raw.filter((item) => score(item) > 0) : raw;

    // Group headers stay in a stable order; relevance sorts inside each group.
    return GROUP_ORDER.flatMap((group) =>
      filtered.filter((item) => item.group === group).sort((a, b) => score(b) - score(a)),
    );
  }, [snap, query, workMode, zenMode, theme, historyResults, bookmarkResults]);

  const activeIndex = items.length === 0 ? -1 : Math.min(selectedIndex, items.length - 1);

  const handleAction = async (item: ActionItem) => {
    switch (item.actionType) {
      case "toggleAiSidebar":
        onToggleAiSidebar();
        break;
      case "toggleWorkMode":
        onToggleWorkMode();
        break;
      case "toggleZen":
        onToggleZen();
        break;
      case "toggleSidebar":
        onToggleSidebar();
        break;
      case "sleepTab":
        await invoke("sleep_tab", { label: `tab-${snap?.active_tab_id}` })
          .then(onRefresh)
          .catch(console.error);
        break;
      case "setTheme":
        if (isThemeId(item.payload ?? null)) onThemeChange(item.payload as ThemeId);
        break;
      case "createTab":
        await invoke("create_tab", { url: null, pinned: false }).then(onRefresh).catch(console.error);
        break;
      case "createSpace":
        await invoke("create_space", {
          name: `Space ${(snap?.spaces.length ?? 0) + 1}`,
          icon: "sparkles",
          color: "#22d3ee",
        }).then(onRefresh).catch(console.error);
        break;
      case "askAiPage": {
        const tab = snap?.tabs.find((t) => t.id === snap.active_tab_id);
        if (!tab) return;
        window.dispatchEvent(
          new CustomEvent("parikaram-ai-ask-page", {
            detail: { url: tab.url, title: tab.title || "Untitled" },
          }),
        );
        onToggleAiSidebar();
        break;
      }
      case "navigateNew":
        await invoke("create_tab", { url: item.payload, pinned: false }).then(onRefresh).catch(console.error);
        break;
      case "navigateActive":
        if (snap?.active_tab_id) {
          await invoke("navigate_tab", { tabId: snap.active_tab_id, input: item.payload }).then(onRefresh).catch(console.error);
        } else {
          await invoke("create_tab", { url: item.payload, pinned: false }).then(onRefresh).catch(console.error);
        }
        break;
      case "switchTab":
        await invoke("activate_tab", { tabId: item.payload }).then(onRefresh).catch(console.error);
        break;
      case "switchSpace":
        await invoke("switch_space", { spaceId: item.payload }).then(onRefresh).catch(console.error);
        break;
      case "splitView":
        if (!snap?.split_tab_id && snap?.active_tab_id) {
          const candidates = snap.tabs.filter(
            (t) => t.space_id === snap.active_space_id && !t.pinned && t.id !== snap.active_tab_id,
          );
          await invoke("set_split_tabs", { secondaryTabId: candidates[0]?.id ?? null }).then(onRefresh).catch(console.error);
        } else {
          await invoke("set_split_tabs", { secondaryTabId: null }).then(onRefresh).catch(console.error);
        }
        break;
    }
    onClose();
  };

  const moveSelection = (delta: number) => {
    if (items.length === 0) return;
    const next = Math.min(Math.max(activeIndex + delta, 0), items.length - 1);
    setSelectedIndex(next);
    document.getElementById(`palette-item-${items[next].id}`)?.scrollIntoView({ block: "nearest" });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveSelection(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveSelection(-1);
    } else if (e.key === "Enter" && activeIndex >= 0 && items[activeIndex]) {
      e.preventDefault();
      void handleAction(items[activeIndex]);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-[999] flex items-start justify-center pt-[14vh]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-fade absolute inset-0 bg-black/55" aria-hidden="true" />

      <div className="glass glass-overlay edge-light animate-rise relative mx-4 w-full max-w-xl overflow-hidden bg-[var(--glass-strong)] shadow-2xl">
        {/* Search */}
        <div className="flex items-center gap-3 border-b border-[var(--stroke-soft)] px-4 py-3.5">
          <Search size={17} className="flex-shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-results"
            aria-autocomplete="list"
            aria-label="Search or run a command"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Jump to a tab, run a command, or type a URL…"
            className="flex-1 bg-transparent text-[13.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
          />
          <kbd className="kbd">ESC</kbd>
        </div>

        {/* Results */}
        <div
          id="command-palette-results"
          role="listbox"
          aria-label="Results"
          className="max-h-[52vh] overflow-y-auto px-1.5 py-1.5"
        >
          {items.length === 0 && (
            <div className="px-4 py-8 text-center text-[12.5px] text-[var(--text-muted)]">
              Nothing matches “{query.trim()}”
            </div>
          )}

          {items.map((item, i) => {
            const startsGroup = i === 0 || items[i - 1].group !== item.group;
            const selected = i === activeIndex;
            return (
              <div key={item.id}>
                {startsGroup && (
                  <div className="px-2.5 pb-1 pt-2.5 text-[9px] font-semibold uppercase tracking-[0.22em] text-[var(--text-muted)]">
                    {item.group}
                  </div>
                )}
                <button
                  id={`palette-item-${item.id}`}
                  role="option"
                  aria-selected={selected}
                  onClick={() => void handleAction(item)}
                  onMouseEnter={() => setSelectedIndex(i)}
                  className={`flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left transition-colors duration-150 ${
                    selected ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--glass-quiet)]"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border ${
                      selected
                        ? "border-[color-mix(in_srgb,var(--accent)_38%,transparent)] text-[var(--accent)]"
                        : "border-[var(--stroke-soft)] text-[var(--text-secondary)]"
                    }`}
                    aria-hidden="true"
                  >
                    {item.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-[12.5px] ${
                        selected ? "text-[var(--text-primary)]" : "text-[var(--text-secondary)]"
                      }`}
                    >
                      {item.label}
                    </span>
                    {item.subtitle && (
                      <span className="mono flex items-center gap-1.5 truncate text-[10px] text-[var(--text-muted)]">
                        {item.subtitle}
                        {item.shortcut && <ShortcutBadge keys={item.shortcut} />}
                      </span>
                    )}
                  </span>
                  {selected && (
                    <kbd className="kbd flex-shrink-0">↵</kbd>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-3 border-t border-[var(--stroke-soft)] px-4 py-2 text-[10px] text-[var(--text-muted)]">
          <span className="flex items-center gap-1">
            <kbd className="kbd">↑</kbd>
            <kbd className="kbd">↓</kbd>
            Navigate
          </span>
          <span className="flex items-center gap-1">
            <kbd className="kbd">↵</kbd>
            Select
          </span>
          <span className="flex items-center gap-1">
            <kbd className="kbd">Esc</kbd>
            Close
          </span>
          <span className="ml-auto flex items-center gap-1 text-[var(--text-secondary)]">
            <Sparkles size={10} className="text-[var(--accent)]" />
            Parikaram
          </span>
        </div>
      </div>
    </div>
  );
}
