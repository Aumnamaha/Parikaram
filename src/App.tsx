import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Minimize2, X } from "lucide-react";
import type { BrowserSnapshot, AppInfo, SplitOrientation } from "./types/browser";
import type { ProfileRecord, BookmarkEntry, DrawerTab, ShieldStatus, DownloadRecord, DownloadProgressPayload } from "./types/store";
import type { PermissionRequest } from "./types/permissions";
import type { DragRegionStyle } from "./types/style";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { CommandPalette } from "./components/CommandPalette";
import { ViewportHost } from "./components/ViewportHost";
import { BookmarksBar } from "./components/BookmarksBar";
import { WorkspaceDrawer } from "./components/WorkspaceDrawer";
import { AiSidebar } from "./components/AiSidebar";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { WorkCanvas } from "./components/WorkCanvas";
import { START_URL, isStartUrl } from "./lib/start-page";
import { applyTheme, auraForSpace, readStoredTheme, type ThemeId } from "./lib/theme";
import { applyAccent, readSettings, saveSettings, type AppSettings } from "./lib/settings";
import { HAS_TAURI } from "./lib/tauri";
import { formatShortcut, isModKey } from "./utils/shortcuts";
import { ShortcutBadge } from "./components/ShortcutBadge";
import { AboutModal } from "./components/ParikaramLogo";
import { SettingsModal } from "./components/SettingsModal";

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
        lastActiveAt: Date.now(),
        isSleeping: false,
      },
    ],
    active_tab_id: WELCOME_TAB_ID,
    split_tab_id: null,
    split_orientation: "horizontal",
    viewport: { x: 0, y: 0, width: 1360, height: 860 },
    overlay_hidden: false,
    is_fullscreen: false,
  };
}

/** The prompt a page is waiting on, limited to one profile and one tab. */
function pendingPermissionFor(
  pending: PermissionRequest[],
  profileId: string,
  tabId: string | null | undefined,
): PermissionRequest | null {
  return pending.find((request) => request.profileId === profileId && request.tabId === tabId) ?? null;
}

function App() {
  const [snap, setSnap] = useState<BrowserSnapshot>(makeDefaultSnapshot);
  const [, setAppInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Left workspace rail expansion (Ctrl+B / rail header button): the
  // preference persists across sessions; the WebView2 bounds follow the
  // 56px <-> 205px width change via ViewportHost's ResizeObserver.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("parikaram.sidebar.collapsed") === "1",
  );
  useEffect(() => {
    try {
      localStorage.setItem("parikaram.sidebar.collapsed", sidebarCollapsed ? "1" : "0");
    } catch {
      /* localStorage unavailable — keep in-memory state */
    }
  }, [sidebarCollapsed]);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [aiSidebarOpen, setAiSidebarOpen] = useState(false);
  const [workMode, setWorkMode] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  // Native OS fullscreen (YouTube HTML5 fullscreen or F11), owned by Rust.
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [windowActive, setWindowActive] = useState(true);
  const [shieldPopoverOpen, setShieldPopoverOpen] = useState(false);
  const [updatePopoverOpen, setUpdatePopoverOpen] = useState(false);
  // Extensions popover lives here (not inside TopBar) so it can join the
  // overlay-hidden coordination: while it is open the native child webviews
  // are hidden, letting the shell's outside-click backdrop catch every click.
  const [extensionsPopoverOpen, setExtensionsPopoverOpen] = useState(false);
  // Google account-switcher popover (TopBar): lives here so it joins the
  // overlay-hidden coordination while open, exactly like the Shields popover.
  const [accountsPopoverOpen, setAccountsPopoverOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  // Settings modal (v0.3.24): hosts the manual "Updates & Version" checker.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeId>(readStoredTheme);
  // App settings (v0.3.25): accent theme, new-tab wallpaper, sidebar density,
  // default search engine and shield default — persisted in localStorage.
  const [settings, setSettings] = useState<AppSettings>(readSettings);

  // Store state (Phase 3B)
  const [profiles, setProfiles] = useState<ProfileRecord[]>([]);
  const [activeProfileId, setActiveProfileId] = useState("default");
  const [bookmarks, setBookmarks] = useState<BookmarkEntry[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("history");

  // Shield state (Phase 4)
  const [shieldStatus, setShieldStatus] = useState<ShieldStatus | null>(null);

  // Site permissions (Phase 3): the page waiting for an Allow/Block decision.
  const [permissionRequest, setPermissionRequest] = useState<PermissionRequest | null>(null);
  const [permissionBusy, setPermissionBusy] = useState(false);

  // Phase 1: find bar + download manager
  const [findOpen, setFindOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [downloads, setDownloads] = useState<DownloadRecord[]>([]);
  // Latest live WebView2 download progress payload (TopBar ring + popover bar).
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressPayload | null>(null);

  // Latest snapshot for keyboard handlers, so the listener is registered once
  // instead of being torn down and re-added on every tab change.
  const snapRef = useRef(snap);
  useEffect(() => {
    snapRef.current = snap;
  }, [snap]);

  // Find highlights belong to a single page, so leaving the tab drops them.
  const previousTabRef = useRef(snap.active_tab_id);
  useEffect(() => {
    if (previousTabRef.current === snap.active_tab_id) return;
    previousTabRef.current = snap.active_tab_id;
    setFindOpen(false);
  }, [snap.active_tab_id]);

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

  const fetchDownloads = useCallback(async (): Promise<DownloadRecord[] | null> => {
    if (!HAS_TAURI) return null;
    try {
      return (await invoke("list_downloads")) as DownloadRecord[];
    } catch (e) {
      console.error("Failed to load downloads:", e);
      return null;
    }
  }, []);

  const refreshDownloads = useCallback(async () => {
    const data = await fetchDownloads();
    if (data) setDownloads(data);
  }, [fetchDownloads]);

  // Rust owns the download rows; these events only signal that the list moved.
  useEffect(() => {
    if (!HAS_TAURI) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    void fetchDownloads().then((data) => {
      if (!disposed && data) setDownloads(data);
    });
    // Native DownloadOperation events drive the TopBar animation and
    // auto-open the Download Manager popover (overlayHidden hides the
    // webviews behind it); started/completed carry `autoOpen: true`.
    const timers: number[] = [];
    const registrations = [
      listen("download:started", () => void refreshDownloads()),
      listen("download:finished", () => void refreshDownloads()),
      listen<DownloadProgressPayload>("parikaram://download-updated", (event) => {
        const payload = event.payload;
        setDownloadProgress(payload);
        if (payload.autoOpen) {
          setDownloadsOpen(true);
          void refreshDownloads();
        }
        if (payload.phase === "completed" || payload.phase === "interrupted") {
          // Keep the completion flash on the button briefly, then settle.
          timers.push(
            window.setTimeout(
              () =>
                setDownloadProgress((current) =>
                  current && current.timestampMs === payload.timestampMs ? null : current
                ),
              2500
            )
          );
        }
      }),
    ];
    for (const registration of registrations) {
      void registration.then((off) => {
        if (disposed) off();
        else unlisteners.push(off);
      }).catch((error) => console.error("Failed to watch downloads:", error));
    }
    return () => {
      disposed = true;
      timers.forEach((timer) => window.clearTimeout(timer));
      unlisteners.forEach((off) => off());
    };
  }, [fetchDownloads, refreshDownloads]);

  // Rust opens tabs itself when a link is middle-clicked, Ctrl/Cmd-clicked,
  // target="_blank"-ed or chosen from the "Open link in new tab" context menu;
  // this event tells the tab bar to refresh immediately, no manual reload.
  useEffect(() => {
    if (!HAS_TAURI) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen("parikaram://tabs-updated", () => void refreshTabs()).then((off) => {
      if (disposed) off();
      else unlisten = off;
    }).catch((error) => console.error("Failed to watch tab updates:", error));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [refreshTabs]);

  // Rust owns native fullscreen (WebView2 ContainsFullScreenElementChanged
  // for page HTML5 fullscreen, the F11 bridge script, and the shell keydown
  // handler); this event keeps the React chrome in sync so the TopBar and
  // Sidebar hide the moment fullscreen engages.
  useEffect(() => {
    if (!HAS_TAURI) return;
    let disposed = false;
    invoke("get_browser_fullscreen")
      .then((value) => {
        if (!disposed) setIsFullscreen(Boolean(value));
      })
      .catch(console.error);
    let unlisten: (() => void) | undefined;
    void listen("parikaram://fullscreen-changed", (event) => {
      if (!disposed) setIsFullscreen(Boolean(event.payload));
    }).then((off) => {
      if (disposed) off();
      else unlisten = off;
    }).catch((error) => console.error("Failed to watch fullscreen changes:", error));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // Idle sweeper (Phase 2). The Rust side owns the ten-minute threshold; the
  // renderer only decides *when* to sweep, so hibernation pauses while the
  // window is unfocused or minimised.
  useEffect(() => {
    if (!HAS_TAURI) return;
    const sweep = () => {
      if (!windowActive) return;
      invoke("sweep_idle_tabs")
        .then((data) => {
          if (!data) return;
          const next = data as BrowserSnapshot;
          // Drop a sweep that raced a newer navigation or tab command.
          const current = snapRef.current;
          if (
            next.active_tab_id !== current.active_tab_id ||
            next.split_tab_id !== current.split_tab_id ||
            next.tabs.length !== current.tabs.length
          ) {
            return;
          }
          setSnap(next);
        })
        .catch((e) => console.error("Failed to sweep idle tabs:", e));
    };
    const timer = window.setInterval(sweep, 60_000);
    return () => window.clearInterval(timer);
  }, [windowActive]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Persist + apply accent whenever settings change (also runs once on mount).
  useEffect(() => {
    saveSettings(settings);
    applyAccent(settings.accent);
  }, [settings]);

  // Default shield enforcement (v0.3.25): align the live global shield toggle
  // with the persisted default once the backend status has loaded.
  useEffect(() => {
    if (!HAS_TAURI || !shieldStatus) return;
    if (shieldStatus.enabled === settings.shieldDefault) return;
    const current = snapRef.current;
    invoke("toggle_global_shield", {
      activeUrl: current.tabs.find((t) => t.id === current.active_tab_id)?.url,
      activeTabId: current.active_tab_id,
    })
      .then((s) => setShieldStatus(s as ShieldStatus))
      .catch((e) => console.error("Failed to sync shield default:", e));
  }, [settings.shieldDefault, shieldStatus]);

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

  // Native request filtering blocks requests in Rust, so the popover counter
  // only needs a throttled refresh while a page loads its trackers.
  useEffect(() => {
    if (!HAS_TAURI) return;
    let timer: number | null = null;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const refresh = () => {
      if (timer) return;
      timer = window.setTimeout(() => {
        timer = null;
        fetchShieldStatus();
      }, 350);
    };
    listen("shield:blocked", refresh)
      .then((off) => {
        if (disposed) off();
        else unlisten = off;
      })
      .catch((e) => console.error("Failed to watch shield blocks:", e));
    return () => {
      disposed = true;
      if (timer) window.clearTimeout(timer);
      unlisten?.();
    };
  }, [fetchShieldStatus]);

  // The Rust permission hook emits every site that has no saved decision; the
  // banner only shows the request of the tab in view.
  useEffect(() => {
    if (!HAS_TAURI) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    listen<PermissionRequest>("permission:requested", (event) => {
      const request = event.payload;
      // A background tab never takes the prompt from the page in view.
      if (request.tabId !== snapRef.current.active_tab_id) return;
      setPermissionRequest(request);
    })
      .then((off) => {
        if (disposed) off();
        else unlisten = off;
      })
      .catch((e) => console.error("Failed to watch permission requests:", e));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // A prompt raised while another tab was active is still pending in Rust, so
  // it is restored when the user returns to the tab that asked.
  useEffect(() => {
    if (!HAS_TAURI) return;
    let cancelled = false;
    void invoke("list_pending_permissions")
      .then((data) => {
        if (cancelled) return;
        setPermissionRequest(
          pendingPermissionFor(
            data as PermissionRequest[],
            activeProfileId,
            snapRef.current.active_tab_id,
          ),
        );
      })
      .catch((e) => console.error("Failed to load permission requests:", e));
    return () => {
      cancelled = true;
    };
  }, [snap.active_tab_id, activeProfileId]);

  /** Applies an explicit split pair + layout orientation (Side-by-Side or Top-Bottom). */
  const splitWith = useCallback(async (secondaryTabId: string | null, orientation: SplitOrientation) => {
    await invoke("set_split_tabs", { secondaryTabId, orientation }).then(refreshTabs).catch(console.error);
  }, [refreshTabs]);

  /**
   * Splits the active tab with the next non-active tab of the active space in
   * the requested layout; while a split is already open it re-applies the
   * existing pair with the new layout instead of opening a third tab.
   */
  const splitActiveWithNext = useCallback(async (orientation: SplitOrientation) => {
    const current = snapRef.current;
    if (current.split_tab_id) {
      await splitWith(current.split_tab_id, orientation);
      return;
    }
    // Splitting with a single tab would open the same page twice.
    const candidates = current.tabs.filter((t) => t.space_id === current.active_space_id && !t.pinned);
    const nextTab = candidates.find((t) => t.id !== current.active_tab_id);
    if (!nextTab) return;
    await splitWith(nextTab.id, orientation);
  }, [splitWith]);

  /** Swaps the two split panes: the secondary becomes primary and vice versa. */
  const swapSplitPanes = useCallback(async () => {
    const current = snapRef.current;
    if (!current.split_tab_id || !current.active_tab_id) return;
    if (current.split_tab_id === current.active_tab_id) return;
    const oldActive = current.active_tab_id;
    const oldSecondary = current.split_tab_id;
    const orientation = current.split_orientation;
    // Activate the secondary pane first, then re-pair with the old primary.
    await invoke("activate_tab", { tabId: oldSecondary }).catch(console.error);
    await splitWith(oldActive, orientation);
  }, [splitWith]);

  const toggleSplitView = useCallback(async () => {
    const current = snapRef.current;
    if (current.split_tab_id) {
      await splitWith(null, current.split_orientation);
      return;
    }
    await splitActiveWithNext("horizontal");
  }, [splitActiveWithNext, splitWith]);

  const openTab = useCallback(() => {
    invoke("create_tab", { url: null, pinned: false }).then(refreshTabs).catch(console.error);
  }, [refreshTabs]);

  const respondPermission = useCallback(
    async (decision: "allow" | "deny", persist: boolean) => {
      const request = permissionRequest;
      if (!request || permissionBusy) return;
      setPermissionBusy(true);
      try {
        await invoke("respond_to_permission", {
          requestId: request.requestId,
          decision,
          persist,
        });
        // A call can ask for the camera and the microphone at once, so show
        // the next prompt the same page queued instead of dropping it.
        const pending = (await invoke("list_pending_permissions")) as PermissionRequest[];
        setPermissionRequest(
          pendingPermissionFor(pending, activeProfileId, snapRef.current.active_tab_id),
        );
      } catch (e) {
        console.error("Failed to answer the permission request:", e);
        // The prompt can only fail once it was answered elsewhere or its tab
        // closed, so the pill is dropped instead of staying dead on screen.
        setPermissionRequest(null);
      } finally {
        setPermissionBusy(false);
      }
    },
    [permissionRequest, permissionBusy, activeProfileId],
  );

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
  const overlayHidden =
    workMode ||
    commandPaletteOpen ||
    shieldPopoverOpen ||
    updatePopoverOpen ||
    downloadsOpen ||
    extensionsPopoverOpen ||
    accountsPopoverOpen ||
    startSurface ||
    aboutOpen;
  // Native fullscreen hides all browser chrome; Zen mode hides it too but
  // keeps the windowed frame.
  const chromeHidden = zenMode || isFullscreen;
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
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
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
        if (updatePopoverOpen) {
          setUpdatePopoverOpen(false);
          return;
        }
        if (downloadsOpen) {
          setDownloadsOpen(false);
          return;
        }
        if (extensionsPopoverOpen) {
          setExtensionsPopoverOpen(false);
          return;
        }
        if (findOpen) {
          setFindOpen(false);
          return;
        }
        if (drawerOpen) {
          setDrawerOpen(false);
          return;
        }
        if (zenMode) setZenMode(false);
        return;
      }
      // F11 toggles native window fullscreen from anywhere in the React
      // shell; F11 pressed inside a child webview is handled by the injected
      // fullscreen bridge script on the Rust side.
      if (e.key === "F11") {
        e.preventDefault();
        void invoke("toggle_browser_fullscreen");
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
        case "j":
          // Ctrl/Cmd+J toggles the Browser Download Manager popover
          // (matches the TopBar Downloads button tooltip).
          e.preventDefault();
          setDownloadsOpen((p) => !p);
          return;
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
        case "f": {
          e.preventDefault();
          const current = snapRef.current.tabs.find((t) => t.id === snapRef.current.active_tab_id);
          if (!current || isStartUrl(current.url)) return;
          if (findOpen) {
            document.querySelector<HTMLInputElement>("[data-find-input='true']")?.select();
          } else {
            setFindOpen(true);
          }
          return;
        }
        default:
          return;
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    aboutOpen,
    settingsOpen,
    commandPaletteOpen,
    shieldPopoverOpen,
    updatePopoverOpen,
    downloadsOpen,
    extensionsPopoverOpen,
    drawerOpen,
    zenMode,
    findOpen,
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

        {!chromeHidden && (
          <TopBar
            snap={snap}
            onRefresh={() => {
              refreshTabs();
              fetchShieldStatus();
            }}
            onToggleSplit={toggleSplitView}
            onApplySplit={splitWith}
            onSplitActiveWithNext={splitActiveWithNext}
            onSwapSplitPanes={swapSplitPanes}
            onOpenCommandPalette={() => setCommandPaletteOpen(true)}
            onToggleAiSidebar={() => setAiSidebarOpen((p) => !p)}
            aiOpen={aiSidebarOpen}
            searchEngine={settings.searchEngine}
            shieldStatus={shieldStatus}
            onShieldStatusChange={setShieldStatus}
            shieldOpen={shieldPopoverOpen}
            onShieldPopoverToggle={setShieldPopoverOpen}
            updateOpen={updatePopoverOpen}
            onUpdatePopoverToggle={setUpdatePopoverOpen}
            onOpenSettings={() => setSettingsOpen(true)}
            workMode={workMode}
            onToggleWorkMode={() => setWorkMode((p) => !p)}
            downloads={downloads}
            downloadsOpen={downloadsOpen}
            onDownloadsPopoverToggle={setDownloadsOpen}
            onDownloadsRefresh={refreshDownloads}
            downloadProgress={downloadProgress}
            extensionsOpen={extensionsPopoverOpen}
            onExtensionsPopoverToggle={setExtensionsPopoverOpen}
            accountsOpen={accountsPopoverOpen}
            onAccountsPopoverToggle={setAccountsPopoverOpen}
          />
        )}

        {!chromeHidden && !workMode && (
          <BookmarksBar bookmarks={bookmarks} snap={snap} onRefresh={refreshStore} />
        )}

        <main
          className={`flex min-h-0 flex-1 gap-2 ${
            isFullscreen ? "p-0" : zenMode ? "p-1.5" : "px-2 pb-2 pt-1.5"
          }`}
        >
          {!chromeHidden && !workMode && (
            <Sidebar
              snap={snap}
              onRefresh={refreshTabs}
              collapsed={sidebarCollapsed}
              onToggleCollapse={() => setSidebarCollapsed((p) => !p)}
              onApplySplit={splitWith}
              profiles={profiles}
              activeProfileId={activeProfileId}
              theme={theme}
              onThemeChange={setTheme}
              density={settings.sidebarDensity}
              onProfilesChanged={refreshStore}
            />
          )}

          <section className="viewport-frame flex min-h-0 min-w-0 flex-1">
            <div
              className={`relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-[var(--viewport-bg)] ${
                isFullscreen ? "" : "m-[5px] rounded-[12px]"
              }`}
            >
              {workMode ? (
                <WorkCanvas snap={snap} activeSpaceId={snap.active_space_id} />
              ) : (
                <>
                  <ViewportHost
                    snap={snap}
                    onRefresh={refreshTabs}
                    wallpaperEnabled={settings.newTabWallpaper}
                    blockedCount={shieldStatus?.total_blocked ?? 0}
                    isActive={windowActive}
                    findOpen={findOpen}
                    onFindClose={() => setFindOpen(false)}
                    permissionRequest={
                      !startSurface && permissionRequest?.profileId === activeProfileId
                        ? permissionRequest
                        : null
                    }
                    permissionBusy={permissionBusy}
                    onPermissionRespond={respondPermission}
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

                  {aiSidebarOpen && (
                    <ErrorBoundary name="Neural panel" onClose={() => setAiSidebarOpen(false)}>
                      <AiSidebar snap={snap} onClose={() => setAiSidebarOpen(false)} onRefresh={refreshTabs} />
                    </ErrorBoundary>
                  )}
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

      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          settings={settings}
          onSettingsChange={updateSettings}
          snap={snap}
          profiles={profiles}
          activeProfileId={activeProfileId}
          onRefresh={refreshTabs}
          onProfilesChanged={refreshStore}
        />
      )}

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
