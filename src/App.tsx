import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Minimize2, X } from "lucide-react";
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
import { START_URL, isStartUrl } from "./lib/start-page";
import { applyTheme, auraForSpace, readStoredTheme, type ThemeId } from "./lib/theme";
import { HAS_TAURI } from "./lib/tauri";
import { formatShortcut, isModKey } from "./utils/shortcuts";
import { ShortcutBadge } from "./components/ShortcutBadge";
import { AboutModal } from "./components/ParikaramLogo";

/* ── DEFAULT_SNAPSHOT: guarantees the UI renders immediately on frame 1,
      never hanging on "Loading..." or "Initializing workspace..." ── */
const WELCOME_TAB_ID = "tab-welcome";
const PERSONAL_SPACE_ID = "space-personal";

function makeDefaultSnapshot(): BrowserSnapshot {
  return {
    spaces: [{ id: PERSONAL_SPACE_ID, name: "Personal", icon: "folder", color: "#6366f1" }],
    active_space_id: PERSONAL_SPACE_ID,
    tabs: [
      {
        id: WELCOME_TAB_ID,
        space_id: PERSONAL_SPACE_ID,
        title: "Welcome to Parikaram",
        url: START_URL,
        pinned: false,
        is_active: true,
        is_loading: false,
      },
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
  const [zenMode, setZenMode] = useState(false);
  const [windowActive, setWindowActive] = useState(true);
  const [shieldPopoverOpen, setShieldPopoverOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeId>(readStoredTheme);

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

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const updateActivity = () => {
      const active = document.visibilityState === "visible" && document.hasFocus();
      document.documentElement.classList.toggle("app-idle", !active);
      setWindowActive(active);
    };
    const onBlur = () => {
      document.documentElement.classList.add("app-idle");
      setWindowActive(false);
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", updateActivity);
    document.addEventListener("visibilitychange", updateActivity);
    updateActivity();
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", updateActivity);
      document.removeEventListener("visibilitychange", updateActivity);
      document.documentElement.classList.remove("app-idle");
    };
  }, []);

  const refreshTabs = useCallback(async () => {
    if (!HAS_TAURI) return;
    try {
      const data = (await invoke("list_tabs")) as BrowserSnapshot;
      // An empty tab list is a valid state (all tabs closed) — do not keep stale tabs.
      if (data) setSnap(data);
    } catch (e) {
      console.error("Failed to list tabs:", e);
    }
  }, []);

  const refreshStore = useCallback(async () => {
    if (!HAS_TAURI) return;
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
    } catch (e) {
      console.error("Failed to refresh store:", e);
    }
  }, []);

  const fetchShieldStatus = useCallback(() => {
    if (!HAS_TAURI) return;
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

  const openTab = useCallback(() => {
    invoke("create_tab", { url: null, pinned: false }).then(refreshTabs).catch(console.error);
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
    return () => {
      cancelled = true;
    };
  }, [refreshTabs, refreshStore]);

  // Shield counters are per active tab, so refresh whenever the snapshot changes.
  useEffect(() => {
    fetchShieldStatus();
  }, [snap, fetchShieldStatus]);

  const activeSpace = snap.spaces.find((s) => s.id === snap.active_space_id);
  const activeTab = snap.tabs.find((t) => t.id === snap.active_tab_id) ?? null;
  const startSurface = isStartUrl(activeTab?.url);
  const aura = auraForSpace(activeSpace?.name, activeSpace?.color);

  // Single source of truth for whether native child webviews must be hidden.
  // The spatial start canvas is React-only, so it needs the webviews out of the way.
  const overlayHidden = workMode || commandPaletteOpen || shieldPopoverOpen || startSurface || aboutOpen;
  useEffect(() => {
    if (!HAS_TAURI) return;
    invoke("set_overlay_hidden", { hidden: overlayHidden }).catch(console.error);
  }, [overlayHidden]);

  // Keyboard shortcuts. Shift combinations are matched before their bare
  // counterparts so Ctrl+Shift+W opens the canvas instead of closing a tab.
  useEffect(() => {
    const focusOmnibox = () => {
      document.querySelector<HTMLInputElement>("[data-omnibox='true']")?.focus();
    };

    const handler = (e: KeyboardEvent) => {
      const mod = isModKey(e);

      if (e.key === "Escape") {
        if (aboutOpen) {
          setAboutOpen(false);
          return;
        }
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
          return;
        }
        if (shieldPopoverOpen) {
          setShieldPopoverOpen(false);
          return;
        }
        if (drawerOpen) {
          setDrawerOpen(false);
          return;
        }
        if (zenMode) setZenMode(false);
        return;
      }
      if (!mod) return;

      const tabId = snapRef.current.active_tab_id;

      // Backslash carries separate bare (Zen) and shifted (split) meanings.
      if (e.code === "Backslash") {
        e.preventDefault();
        if (e.shiftKey) {
          void toggleSplitView();
        } else {
          setZenMode((p) => !p);
          setCommandPaletteOpen(false);
          setShieldPopoverOpen(false);
        }
        return;
      }

      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((p) => !p);
        return;
      }

      if (e.shiftKey) {
        switch (e.key.toLowerCase()) {
          case "a":
            e.preventDefault();
            setAboutOpen((p) => !p);
            return;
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
          openTab();
          return;
        case "w":
          e.preventDefault();
          if (tabId) invoke("close_tab", { tabId }).then(refreshTabs).catch(console.error);
          return;
        case "l":
          e.preventDefault();
          focusOmnibox();
          return;
        case "b":
          e.preventDefault();
          setSidebarCollapsed((p) => !p);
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
  }, [
    aboutOpen,
    commandPaletteOpen,
    shieldPopoverOpen,
    drawerOpen,
    zenMode,
    openTab,
    refreshTabs,
    toggleSplitView,
  ]);

  return (
    <div className="relative flex h-screen w-screen select-none flex-col overflow-hidden text-[var(--text-primary)]">
      {/* Space-reactive ambient aurora — recolours on Space switch. */}
      <div className="aurora" aria-hidden="true">
        <span className="aurora-blob" style={{ backgroundColor: aura.primary }} />
        <span className="aurora-blob" style={{ backgroundColor: aura.secondary }} />
        <span className="aurora-blob" style={{ backgroundColor: aura.tertiary }} />
      </div>
      <div className="grain" aria-hidden="true" />

      <div className="relative z-10 flex h-full min-h-0 flex-col">
        {/* Error banner — only meaningful when the native backend is present. */}
        {error && HAS_TAURI && (
          <div
            role="alert"
            className="z-50 flex items-center gap-2 border-b border-rose-500/20 bg-rose-500/[0.08] px-3 py-1.5 text-[11px] text-rose-400"
            style={{ WebkitAppRegion: "no-drag" } as DragRegionStyle}
          >
            <span aria-hidden="true">⚠</span>
            <span className="flex-1 truncate">{error}</span>
            <button
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="flex h-4 w-4 items-center justify-center rounded hover:bg-rose-500/20"
            >
              <X size={11} />
            </button>
          </div>
        )}

        {!zenMode && (
          <TopBar
            snap={snap}
            onRefresh={() => {
              refreshTabs();
              fetchShieldStatus();
            }}
            onToggleSplit={toggleSplitView}
            onOpenCommandPalette={() => setCommandPaletteOpen(true)}
            onToggleAiSidebar={() => setAiSidebarOpen((p) => !p)}
            aiOpen={aiSidebarOpen}
            shieldStatus={shieldStatus}
            onShieldStatusChange={setShieldStatus}
            shieldOpen={shieldPopoverOpen}
            onShieldPopoverToggle={setShieldPopoverOpen}
            workMode={workMode}
            onToggleWorkMode={() => setWorkMode((p) => !p)}
          />
        )}

        {!zenMode && !workMode && (
          <BookmarksBar bookmarks={bookmarks} snap={snap} onRefresh={refreshStore} />
        )}

        <main className={`flex min-h-0 flex-1 gap-2 ${zenMode ? "p-1.5" : "px-2 pb-2 pt-1.5"}`}>
          {!zenMode && !workMode && (
            <Sidebar
              snap={snap}
              onRefresh={refreshTabs}
              collapsed={sidebarCollapsed}
              onToggleCollapse={() => setSidebarCollapsed((p) => !p)}
              profiles={profiles}
              activeProfileId={activeProfileId}
              theme={theme}
              onThemeChange={setTheme}
            />
          )}

          <section className="viewport-frame flex min-h-0 min-w-0 flex-1">
            <div className="relative m-[5px] flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-[12px] bg-[var(--viewport-bg)]">
              {workMode ? (
                <WorkCanvas snap={snap} activeSpaceId={snap.active_space_id} />
              ) : (
                <>
                  <ViewportHost
                    snap={snap}
                    onRefresh={refreshTabs}
                    blockedCount={shieldStatus?.total_blocked ?? 0}
                    isActive={windowActive}
                  />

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

                  {aiSidebarOpen && <AiSidebar snap={snap} onClose={() => setAiSidebarOpen(false)} />}
                </>
              )}
            </div>
          </section>
        </main>
      </div>

      {/* Zen mode keeps a whisper of chrome so the exit gesture is discoverable. */}
      {zenMode && (
        <button
          onClick={() => setZenMode(false)}
          className="glass animate-fade fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] text-[var(--text-secondary)] opacity-60 transition-opacity duration-200 hover:opacity-100"
          aria-label="Exit Zen mode"
          title={`Exit Zen mode (${formatShortcut(["Mod", "\\"])})`}
          style={{ WebkitAppRegion: "no-drag" } as DragRegionStyle}
        >
          <Minimize2 size={12} />
          <span>Zen</span>
          <ShortcutBadge keys={["Mod", "\\"]} />
        </button>
      )}

      {aboutOpen && <AboutModal onClose={() => setAboutOpen(false)} />}

      {commandPaletteOpen && (
        <CommandPalette
          snap={snap}
          workMode={workMode}
          zenMode={zenMode}
          theme={theme}
          onRefresh={refreshTabs}
          onClose={() => setCommandPaletteOpen(false)}
          onToggleAiSidebar={() => setAiSidebarOpen((p) => !p)}
          onToggleWorkMode={() => setWorkMode((p) => !p)}
          onToggleZen={() => setZenMode((p) => !p)}
          onToggleSidebar={() => setSidebarCollapsed((p) => !p)}
          onThemeChange={setTheme}
        />
      )}
    </div>
  );
}

export default App;
