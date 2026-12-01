import { Star, X, Globe } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { BookmarkEntry } from "../types/store";
import type { BrowserSnapshot } from "../types/browser";
import type { DragRegionStyle } from "../types/style";
import { getHost } from "../lib/url";

interface BookmarksBarProps {
  bookmarks: BookmarkEntry[];
  snap: BrowserSnapshot | null;
  onRefresh: () => void;
}

export function BookmarksBar({ bookmarks, snap, onRefresh }: BookmarksBarProps) {
  if (bookmarks.length === 0 || !snap) return null;

  const activeTab = snap.tabs.find((t) => t.id === snap.active_tab_id);
  const isCurrentPageBookmarked = bookmarks.some(
    (b) => b.url === activeTab?.url && activeTab?.url !== "about:blank"
  );

  const handleNavigate = async (url: string) => {
    if (!snap || !snap.active_tab_id) return;
    await invoke("navigate_tab", { tabId: snap.active_tab_id, input: url })
      .then(onRefresh).catch(console.error);
  };

  const handleToggleBookmark = async () => {
    if (!activeTab) return;
    try {
      const existing = bookmarks.find((b) => b.url === activeTab.url);
      if (existing) {
        await invoke("remove_bookmark", { id: existing.id }).then(onRefresh).catch(console.error);
      } else {
        await invoke("add_bookmark", { title: activeTab.title, url: activeTab.url, spaceId: null })
          .then(onRefresh).catch(console.error);
      }
    } catch (e) { console.error("Bookmark toggle failed:", e); }
  };

  const handleRemove = async (id: string) => {
    await invoke("remove_bookmark", { id }).then(onRefresh).catch(console.error);
  };

  return (
    <div className="h-8 flex items-center gap-1 px-3 overflow-x-auto bg-[var(--bg-secondary)]/60 border-b border-[var(--border-subtle)] backdrop-blur-sm" style={{ WebkitAppRegion: "no-drag" } as DragRegionStyle}>
      <div className="flex items-center gap-1 flex-1 overflow-x-auto">
        {bookmarks.map((bm) => (
          <div
            key={bm.id}
            className="group flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-white/5 hover:bg-white/10 transition-colors flex-shrink-0 max-w-[180px]"
          >
            <button onClick={() => handleNavigate(bm.url)} className="flex min-w-0 items-center gap-1" title={bm.title || bm.url}>
              <Globe size={10} className="opacity-40 flex-shrink-0" aria-hidden="true" />
              <span className="truncate">{getHost(bm.url)}</span>
            </button>
            <button
              onClick={() => handleRemove(bm.id)}
              aria-label={`Remove bookmark ${bm.title || bm.url}`}
              className="flex h-4 w-4 flex-shrink-0 items-center justify-center opacity-0 transition-opacity group-hover:opacity-60 hover:!opacity-100 focus:opacity-100"
            >
              <X size={10} />
            </button>
          </div>
        ))}
      </div>

      {activeTab?.url && activeTab.url !== "about:blank" && (
        <button onClick={handleToggleBookmark} aria-label={isCurrentPageBookmarked ? "Remove bookmark" : "Bookmark this page"} className={`flex-shrink-0 w-6 h-5 flex items-center justify-center rounded transition-colors ${
          isCurrentPageBookmarked ? "text-yellow-400" : "text-[var(--text-secondary)] hover:text-yellow-400"
        }`} title={isCurrentPageBookmarked ? "Remove bookmark" : "Bookmark this page"}>
          <Star size={13} fill={isCurrentPageBookmarked ? "currentColor" : "none"} />
        </button>
      )}
    </div>
  );
}
