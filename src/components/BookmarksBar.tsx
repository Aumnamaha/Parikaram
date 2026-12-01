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
    (b) => b.url === activeTab?.url && activeTab?.url !== "about:blank",
  );

  const handleNavigate = async (url: string) => {
    if (!snap || !snap.active_tab_id) return;
    await invoke("navigate_tab", { tabId: snap.active_tab_id, input: url }).then(onRefresh).catch(console.error);
  };

  const handleToggleBookmark = async () => {
    if (!activeTab) return;
    try {
      const existing = bookmarks.find((b) => b.url === activeTab.url);
      if (existing) {
        await invoke("remove_bookmark", { id: existing.id }).then(onRefresh).catch(console.error);
      } else {
        await invoke("add_bookmark", { title: activeTab.title, url: activeTab.url, spaceId: null })
          .then(onRefresh)
          .catch(console.error);
      }
    } catch (e) {
      console.error("Bookmark toggle failed:", e);
    }
  };

  const handleRemove = async (id: string) => {
    await invoke("remove_bookmark", { id }).then(onRefresh).catch(console.error);
  };

  return (
    <div
      className="flex h-8 shrink-0 items-center gap-1.5 px-3"
      style={{ WebkitAppRegion: "no-drag" } as DragRegionStyle}
    >
      <div className="flex flex-1 items-center gap-1 overflow-x-auto">
        {bookmarks.map((bm) => (
          <div
            key={bm.id}
            className="group flex max-w-[190px] flex-shrink-0 items-center gap-1.5 rounded-full border border-transparent px-2 py-[3px] text-[10.5px] text-[var(--text-secondary)] transition-colors duration-200 hover:border-[var(--stroke-soft)] hover:bg-[var(--glass-quiet)] hover:text-[var(--text-primary)]"
          >
            <button
              onClick={() => handleNavigate(bm.url)}
              className="flex min-w-0 items-center gap-1.5"
              title={bm.title || bm.url}
            >
              <Globe size={9} className="flex-shrink-0 opacity-50" aria-hidden="true" />
              <span className="mono truncate">{getHost(bm.url) || bm.title}</span>
            </button>
            <button
              onClick={() => handleRemove(bm.id)}
              aria-label={`Remove bookmark ${bm.title || bm.url}`}
              className="flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-60 hover:opacity-100 focus-visible:opacity-100"
            >
              <X size={9} />
            </button>
          </div>
        ))}
      </div>

      {activeTab?.url && activeTab.url !== "about:blank" && (
        <button
          onClick={handleToggleBookmark}
          aria-label={isCurrentPageBookmarked ? "Remove bookmark" : "Bookmark this page"}
          title={isCurrentPageBookmarked ? "Remove bookmark" : "Bookmark this page"}
          className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full transition-colors duration-200 ${
            isCurrentPageBookmarked
              ? "text-amber-400"
              : "text-[var(--text-muted)] hover:bg-[var(--glass-quiet)] hover:text-amber-400"
          }`}
        >
          <Star size={12} fill={isCurrentPageBookmarked ? "currentColor" : "none"} />
        </button>
      )}
    </div>
  );
}
