import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { X } from "lucide-react";
import type { BrowserSnapshot, AppInfo } from "./types/browser";
import type { ProfileRecord, BookmarkEntry, DrawerTab, ShieldStatus } from "./types/store";
import type { DragRegionStyle } from "./types/style";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { CommandPalette } from "./components/CommandPalette";
import { ViewportHost } from "./components/ViewportHost";
import { BookmarksBar } from "./components/BookmarksBar";
import { WorkspaceDrawer } from "./components/WorkspaceDrawer";
import { AiSidebar } from "./components/AiSidebar";
import { WorkCanvas } from "./components/WorkCanvas";

/* ── DEFAULT_SNAPSHOT: guarantees the UI renders immediately on frame 1, never hanging on "Loading..." or "Initializing workspace..." ── */
const WELCOME_TAB_ID = "tab-welcome";
const PERSONAL_SPACE_ID = "space-personal";

function makeDefaultSnapshot(): BrowserSnapshot {
  return {
    spaces: [{ id: PERSONAL_SPACE_ID, name: "Personal", icon: "folder", color: "#6366f1" }],
    active_space_id: PERSONAL_SPACE_ID,
    tabs: [
      { id: WELCOME_TAB_ID, space_id: PERSONAL_SPACE_ID, title: "Welcome to Parikaram", url: "https://example.com", pinned: false, is_active: true, is_loading: false },
    ],
    active_tab_id: WELCOME_TAB_ID,
    split_tab_id: null,
    viewport: { x: 0, y: 0, width: 1360, height: 860 },
    overlay_hidden: false,
  };
}

function App() {
  const [snap, setSnap] = useState<BrowserSnapshot>(makeDefaultSnapshot);
  const [, setAppInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [aiSidebarOpen, setAiSidebarOpen] = useState(false);
  const [workMode, setWorkMode] = useState(false);
  const [shieldPopoverOpen, setShieldPopoverOpen] = useState(false);

  // Store state (Phase 3B)
  const [profiles, setProfiles] = useState<ProfileRecord[]>([]);
  const [activeProfileId, setActiveProfileId] = useState("default");
  const [bookmarks, setBookmarks] = useState<BookmarkEntry[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("history");

  // Shield state (Phase 4)
  const [shieldStatus, setShieldStatus] = useState<ShieldStatus | null>(null);

  // Latest snapshot for keyboard handlers, so the listener is registered once
  // instead of being torn down and re-added on every tab change.
  const snapRef = useRef(snap);
  useEffect(() => {
    snapRef.current = snap;
  }, [snap]);

  const refreshTabs = useCallback(async () => {
    try {
      const data = await invoke("list_tabs") as BrowserSnapshot;
      // An empty tab list is a valid state (all tabs closed) — do not keep stale tabs.
      if (data) setSnap(data);
    } catch (e) { console.error("Failed to list tabs:", e); }
  }, []);

  const refreshStore = useCallback(async () => {
    try {
      const [profilesResult, bookmarksResult] = await Promise.all([
        invoke("list_profiles").then((r) => {
          const data = r as [ProfileRecord[], string];
          setActiveProfileId(data[1]);
          return data[0];
        }),
        invoke("list_bookmarks").then((r) => r as BookmarkEntry[]),
      ]);
      setProfiles(profilesResult);
      setBookmarks(bookmarksResult);
    } catch (e) { console.error("Failed to refresh store:", e); }
  }, []);

  const fetchShieldStatus = useCallback(() => {
    const current = snapRef.current;
    if (!current.active_tab_id) return;
    invoke("get_shield_status", {
      activeUrl: current.tabs.find((t) => t.id === current.active_tab_id)?.url,
      activeTabId: current.active_tab_id,
    })
      .then((data) => setShieldStatus(data as ShieldStatus))
      .catch((e) => console.error("Failed to fetch shield status:", e));
  }, []);

  const toggleSplitView = useCallback(async () => {
    const current = snapRef.current;
    if (current.split_tab_id) {
      await invoke("set_split_tabs", { secondaryTabId: null }).then(refreshTabs).catch(console.error);
      return;
    }
    // Splitting with a single tab would open the same page twice.
    const candidates = current.tabs.filter((t) => t.space_id === current.active_space_id && !t.pinned);
    const nextTab = candidates.find((t) => t.id !== current.active_tab_id);
    if (!nextTab) return;
    await invoke("set_split_tabs", { secondaryTabId: nextTab.id }).then(refreshTabs).catch(console.error);
  }, [refreshTabs]);

  // Initialize once. Kept separate from the shield refresh so a tab change
  // never re-fetches profiles, bookmarks and app info.
  useEffect(() => {
    let cancelled = false;
    const initialize = async () => {
      const results = await Promise.allSettled([
        refreshTabs(),
        invoke("get_app_info").then((info) => {
          if (!cancelled) setAppInfo(info as AppInfo);
        }),
        refreshStore(),
      ]);
      if (cancelled) return;
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      if (rejected.length > 0) {
        setError(rejected.map((r) => String(r.reason)).join("; ") || "Some initial data failed to load");
      }
    };
    void initialize();
    return () => { cancelled = true; };
  }, [refreshTabs, refreshStore]);

  // Shield counters are per active tab, so refresh whenever the snapshot changes.
  useEffect(() => {
    fetchShieldStatus();
  }, [snap, fetchShieldStatus]);

  // Single source of truth for whether native child webviews must be hidden.
  const overlayHidden = workMode || commandPaletteOpen || shieldPopoverOpen;
  useEffect(() => {
    invoke("set_overlay_hidden", { hidden: overlayHidden }).catch(console.error);
  }, [overlayHidden]);

  // Keyboard shortcuts
  useEffect(() => {
    const focusOmnibox = () => {
      document.querySelector<HTMLInputElement>("[data-omnibox='true']")?.focus();
    };

    const handler = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === "Escape") {
        if (commandPaletteOpen) setCommandPaletteOpen(false);
        if (drawerOpen) setDrawerOpen(false);
        return;
      }
      if (!mod) return;

      const tabId = snapRef.current.active_tab_id;

      // Shift combinations must be matched first: Ctrl+Shift+W is the canvas
      // toggle, not "close tab".
      if (e.shiftKey) {
        switch (e.key.toLowerCase()) {
          case "w":
            e.preventDefault();
            setWorkMode((p) => !p);
            return;
          case "h":
            e.preventDefault();
            setDrawerTab("history");
            setDrawerOpen(true);
            return;
          case "d":
            e.preventDefault();
            setDrawerOpen((p) => !p);
            return;
          case " ":
            e.preventDefault();
            setCommandPaletteOpen((p) => !p);
            return;
          default:
            return;
        }
      }

      switch (e.key.toLowerCase()) {
        case "t":
          e.preventDefault();
          invoke("create_tab", { url: null, pinned: false }).then(refreshTabs).catch(console.error);
          return;
        case "w":
          e.preventDefault();
          if (tabId) invoke("close_tab", { tabId }).then(refreshTabs).catch(console.error);
          return;
        case "l":
          e.preventDefault();
          focusOmnibox();
          return;
        case "\\":
          e.preventDefault();
          void toggleSplitView();
          return;
        case "e":
          e.preventDefault();
          setAiSidebarOpen((p) => !p);
          return;
        default:
          return;
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [commandPaletteOpen, drawerOpen, refreshTabs, toggleSplitView]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#090b10] select-none text-zinc-200">
      {/* Error banner */}
      {error && (
        <div role="alert" className="z-50 flex items-center gap-2 border-b border-red-500/20 bg-red-500/[0.06] px-3 py-1.5 text-[11px] text-red-400" style={{ WebkitAppRegion: "no-drag" } as DragRegionStyle}>
          <span aria-hidden="true">⚠</span>
          <span className="flex-1 truncate">{error}</span>
          <button onClick={() => setError(null)} aria-label="Dismiss error" className="flex h-4 w-4 items-center justify-center rounded hover:bg-red-500/20">
            <X size={11} />
          </button>
        </div>
      )}

      {/* TopBar — always rendered unconditionally */}
      <TopBar
        snap={snap}
        onRefresh={() => { refreshTabs(); fetchShieldStatus(); }}
        onToggleSplit={toggleSplitView}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onToggleAiSidebar={() => setAiSidebarOpen((p) => !p)}
        shieldStatus={shieldStatus}
        onShieldStatusChange={setShieldStatus}
        shieldOpen={shieldPopoverOpen}
        onShieldPopoverToggle={setShieldPopoverOpen}
        workMode={workMode}
        onToggleWorkMode={() => setWorkMode((p) => !p)}
      />

      {/* Bookmarks Bar — always rendered in browser mode */}
      {!workMode && (
        <BookmarksBar bookmarks={bookmarks} snap={snap} onRefresh={refreshStore} />
      )}

      {workMode ? (
        /* ── Work Canvas Mode — Zephium inset frame ──────────── */
        <div className="flex-1 bg-[#090b10] p-1.5 overflow-hidden">
          <div className="h-full rounded-xl border border-white/[0.08] bg-[#0e1118] shadow-2xl overflow-hidden relative">
            <WorkCanvas snap={snap} activeSpaceId={snap.active_space_id} />
          </div>
        </div>
      ) : (
        /* ── Browser Mode — Zephium inset frame ─────────────── */
        <div className="relative flex flex-1 min-h-0 min-w-0 overflow-hidden">
          {/* Sidebar — left panel, shrink-0, obsidian */}
          <Sidebar
            snap={snap}
            onRefresh={refreshTabs}
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((p) => !p)}
            profiles={profiles}
            activeProfileId={activeProfileId}
          />

          {/* Main viewport area — Zephium inset framed card */}
          <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
            <ViewportHost snap={snap} onRefresh={refreshTabs} />

            {/* Workspace Drawer — right docked panel */}
            {drawerOpen && (
              <WorkspaceDrawer
                open={drawerOpen}
                activeTab={drawerTab}
                activeTabId={snap.active_tab_id}
                onClose={() => setDrawerOpen(false)}
                onTabChange={(tab) => setDrawerTab(tab)}
                onRefresh={refreshTabs}
              />
            )}

            {/* AI Assistant Sidebar — right docked panel */}
            {aiSidebarOpen && (
              <AiSidebar snap={snap} onClose={() => setAiSidebarOpen(false)} />
            )}
          </div>
        </div>
      )}

      {/* Command Palette (browser mode only) */}
      {!workMode && commandPaletteOpen && (
        <CommandPalette
          snap={snap}
          workMode={workMode}
          onRefresh={refreshTabs}
          onClose={() => setCommandPaletteOpen(false)}
          onToggleAiSidebar={() => setAiSidebarOpen(true)}
          onToggleWorkMode={() => setWorkMode((p) => !p)}
        />
      )}
    </div>
  );
}

export default App;
