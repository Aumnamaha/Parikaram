import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Search, Globe, Folder, Monitor, SplitSquareHorizontal, X, Bot, Layers, Clock } from "lucide-react";
import type { BrowserSnapshot } from "../types/browser";
import type { HistoryEntry, BookmarkEntry } from "../types/store";
import { getHost } from "../lib/url";

interface CommandPaletteProps {
  snap: BrowserSnapshot | null;
  workMode: boolean;
  onRefresh: () => void;
  onClose: () => void;
  onToggleAiSidebar: () => void;
  onToggleWorkMode: () => void;
}

type ActionType =
  | "navigateNew"
  | "navigateActive"
  | "switchTab"
  | "switchSpace"
  | "splitView"
  | "toggleAiSidebar"
  | "askAiPage"
  | "toggleWorkMode";

interface ActionItem {
  id: string;
  label: string;
  subtitle?: string;
  icon: React.ReactNode;
  actionType: ActionType;
  payload?: string;
}

export function CommandPalette({ snap, workMode, onRefresh, onClose, onToggleAiSidebar, onToggleWorkMode }: CommandPaletteProps) {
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
    const matches = (text: string) => !lower || text.toLowerCase().includes(lower);
    const matchesAny = (...texts: string[]) => !lower || texts.some(matches);

    const activeTab = snap.tabs.find((t) => t.id === snap.active_tab_id) ?? null;
    const list: ActionItem[] = [];

    if (trimmed) {
      const isUrl = !trimmed.includes(" ") && trimmed.includes(".");
      list.push({
        id: "nav-new",
        label: `Open “${trimmed}” in a new tab`,
        subtitle: isUrl ? "URL" : "Search the web",
        icon: <Globe size={14} />,
        actionType: "navigateNew",
        payload: trimmed,
      });
      if (activeTab) {
        list.push({
          id: "nav-active",
          label: `Go to “${trimmed}” in this tab`,
          subtitle: isUrl ? "URL" : "Search the web",
          icon: <Monitor size={14} />,
          actionType: "navigateActive",
          payload: trimmed,
        });
      }
    }

    const actions: ActionItem[] = [];
    for (const tab of snap.tabs) {
      if (lower && !`${tab.title} ${tab.url}`.toLowerCase().includes(lower)) continue;
      const spaceName = snap.spaces.find((s) => s.id === tab.space_id)?.name;
      actions.push({
        id: `tab-${tab.id}`,
        label: tab.title || "Untitled",
        subtitle: `${getHost(tab.url)}${tab.space_id === snap.active_space_id ? "" : ` · ${spaceName ?? "Other space"}`}`,
        icon: <Monitor size={14} />,
        actionType: "switchTab",
        payload: tab.id,
      });
    }
    for (const space of snap.spaces) {
      if (!matches(space.name)) continue;
      const count = snap.tabs.filter((t) => t.space_id === space.id).length;
      actions.push({
        id: `space-${space.id}`,
        label: space.name,
        subtitle: `${count} ${count === 1 ? "tab" : "tabs"}`,
        icon: <Folder size={14} />,
        actionType: "switchSpace",
        payload: space.id,
      });
    }
    if (matchesAny("switch canvas", "browser mode", "work canvas", "spatial")) {
      actions.push({
        id: "toggle-work-mode",
        label: workMode ? "Switch to Browser Mode" : "Switch to Spatial Work Canvas",
        subtitle: workMode ? "Return to tabbed browsing (Ctrl+Shift+W)" : "Infinite canvas with AI cards (Ctrl+Shift+W)",
        icon: <Layers size={14} />,
        actionType: "toggleWorkMode",
      });
    }
    if (matchesAny("toggle ai", "assistant")) {
      actions.push({
        id: "ai-toggle",
        label: "Toggle AI Assistant",
        subtitle: "Open the sidebar with Ctrl+E",
        icon: <Bot size={14} />,
        actionType: "toggleAiSidebar",
      });
    }
    if (activeTab && matchesAny("ask ai", "page context")) {
      actions.push({
        id: "ai-ask",
        label: "Ask AI About This Page",
        subtitle: `Attach ${getHost(activeTab.url)} as context`,
        icon: <Bot size={14} />,
        actionType: "askAiPage",
      });
    }
    if (snap.split_tab_id) {
      actions.push({
        id: "split-off",
        label: "Close Split View",
        subtitle: "Return to a single pane",
        icon: <X size={14} />,
        actionType: "splitView",
      });
    } else if (snap.tabs.filter((t) => t.space_id === snap.active_space_id && !t.pinned).length > 1) {
      actions.push({
        id: "split-on",
        label: "Toggle Split View",
        subtitle: "Open the active tab alongside another tab",
        icon: <SplitSquareHorizontal size={14} />,
        actionType: "splitView",
      });
    }

    const history: ActionItem[] = historyResults.map((h) => ({
      id: `history-${h.id}`,
      label: h.title || h.url,
      subtitle: h.url,
      icon: <Clock size={14} />,
      actionType: "navigateActive",
      payload: h.url,
    }));

    const bookmarks: ActionItem[] = bookmarkResults.map((b) => ({
      id: `bookmark-${b.id}`,
      label: b.title || b.url,
      subtitle: b.url,
      icon: <Globe size={14} />,
      actionType: "navigateNew",
      payload: b.url,
    }));

    return [...list, ...actions, ...history, ...bookmarks];
  }, [snap, query, workMode, historyResults, bookmarkResults]);

  const activeIndex = items.length === 0 ? -1 : Math.min(selectedIndex, items.length - 1);

  const handleAction = async (item: ActionItem) => {
    switch (item.actionType) {
      case "toggleAiSidebar":
        onToggleAiSidebar();
        break;
      case "toggleWorkMode":
        onToggleWorkMode();
        break;
      case "askAiPage": {
        const tab = snap?.tabs.find((t) => t.id === snap.active_tab_id);
        if (!tab) return;
        window.dispatchEvent(new CustomEvent("parikaram-ai-ask-page", {
          detail: { url: tab.url, title: tab.title || "Untitled" },
        }));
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
        if (item.id === "split-on" && snap?.active_tab_id) {
          const candidates = snap.tabs.filter((t) => t.space_id === snap.active_space_id && !t.pinned && t.id !== snap.active_tab_id);
          await invoke("set_split_tabs", { secondaryTabId: candidates[0]?.id ?? null }).then(onRefresh).catch(console.error);
        } else {
          await invoke("set_split_tabs", { secondaryTabId: null }).then(onRefresh).catch(console.error);
        }
        break;
    }
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, Math.max(items.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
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
      className="fixed inset-0 z-[999] flex items-start justify-center pt-[18vh]"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      {/* Backdrop - darkened overlay */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" aria-hidden="true" />

      {/* Palette container */}
      <div className="relative w-full max-w-lg mx-4 rounded-xl overflow-hidden shadow-2xl border border-[var(--border-subtle)]" style={{ backgroundColor: "rgba(18, 18, 30, 0.98)" }}>
        {/* Search input */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border-subtle)]">
          <Search size={18} className="text-[var(--accent)] flex-shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-results"
            aria-autocomplete="list"
            aria-label="Search or run a command"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelectedIndex(0); }}
            onKeyDown={handleKeyDown}
            placeholder="Type a URL, search query, or command..."
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--text-secondary)]"
          />
          <kbd className="px-2 py-0.5 text-[10px] rounded border border-[var(--border-subtle)] text-[var(--text-secondary)]">ESC</kbd>
        </div>

        {/* Results list */}
        <div id="command-palette-results" role="listbox" aria-label="Results" className="max-h-72 overflow-y-auto py-1">
          {items.length === 0 && (
            <div className="px-4 py-6 text-center text-sm text-[var(--text-secondary)]">No matching commands</div>
          )}
          {items.map((item, i) => (
            <button
              key={item.id}
              role="option"
              aria-selected={i === activeIndex}
              onClick={() => handleAction(item)}
              onMouseEnter={() => setSelectedIndex(i)}
              className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${i === activeIndex ? "bg-[var(--accent)]/10" : "hover:bg-white/[0.03]"}`}
            >
              <span className="text-[var(--accent)] flex-shrink-0" aria-hidden="true">{item.icon}</span>
              <div className="flex-1 min-w-0">
                <div className={`text-sm truncate ${i === activeIndex ? "text-[var(--accent)]" : "text-[var(--text-primary)]"}`}>{item.label}</div>
                {item.subtitle && <div className="text-xs text-[var(--text-secondary)] truncate">{item.subtitle}</div>}
              </div>
            </button>
          ))}
        </div>

        {/* Footer */}
        <div className="px-4 py-2 border-t border-[var(--border-subtle)] flex items-center gap-3 text-[10px] text-[var(--text-secondary)]">
          <span><kbd className="px-1 rounded bg-white/5">↑↓</kbd> Navigate</span>
          <span><kbd className="px-1 rounded bg-white/5">Enter</kbd> Select</span>
          <span><kbd className="px-1 rounded bg-white/5">Esc</kbd> Close</span>
        </div>
      </div>
    </div>
  );
}
