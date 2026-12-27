import { test as base, expect } from "@playwright/test";

type TauriMockOptions = {
  failCommands?: Record<string, string>;
  downloads?: Array<Record<string, unknown>>;
  shield?: Record<string, unknown>;
};

function mockTauriScript(options: TauriMockOptions) {
  const failCommands = options.failCommands ?? {};
  const downloads = options.downloads ?? [];
  const shield = options.shield ?? {
    enabled: true,
    active_domain: "example.com",
    active_domain_enabled: true,
    total_blocked: 3,
    active_tab_blocked: 1,
    recent_blocked: [],
    blocked_by_domain: [],
  };

  const now = Date.now();
  const snapshot = {
    spaces: [{ id: "space-personal", name: "Personal", icon: "folder", color: "#6366f1" }],
    active_space_id: "space-personal",
    tabs: [
      {
        id: "tab-welcome",
        space_id: "space-personal",
        title: "Welcome to Parikaram",
        url: "parikaram://start",
        pinned: false,
        is_active: true,
        is_loading: false,
        lastActiveAt: now,
        isSleeping: false,
      },
    ],
    active_tab_id: "tab-welcome",
    split_tab_id: null,
    split_orientation: "horizontal",
    viewport: { x: 0, y: 0, width: 1360, height: 860 },
    overlay_hidden: false,
    is_fullscreen: false,
  };

  const profiles = [{ id: "default", name: "Default", accent_color: "#6366f1", created_at: now }];
  const state = { snapshot, profiles, bookmarks: [], downloads, shield, failCommands };
  (window as unknown as { __PARIKARAM_TEST_STATE__: typeof state }).__PARIKARAM_TEST_STATE__ = state;

  (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
      if (state.failCommands[cmd]) throw new Error(state.failCommands[cmd]);
      switch (cmd) {
        case "plugin:event|listen":
          return Math.floor(Math.random() * 100000);
        case "plugin:event|unlisten":
          return null;
        case "list_tabs":
        case "sweep_idle_tabs":
          return state.snapshot;
        case "get_browser_fullscreen":
          return state.snapshot.is_fullscreen;
        case "list_profiles":
          return state.profiles;
        case "list_bookmarks":
          return state.bookmarks;
        case "list_downloads":
          return state.downloads;
        case "get_shield_status":
          return state.shield;
        case "get_app_info":
          return { version: "0.3.3-test", current_os: "windows" };
        case "list_pending_permissions":
          return [];
        case "set_overlay_hidden":
          state.snapshot.overlay_hidden = Boolean(args.hidden);
          return null;
        case "create_tab": {
          const id = `tab-${Math.random().toString(16).slice(2)}`;
          state.snapshot.tabs.forEach((t) => (t.is_active = false));
          state.snapshot.tabs.push({
            id,
            space_id: state.snapshot.active_space_id,
            title: "New Tab",
            url: String(args.url ?? "parikaram://start"),
            pinned: Boolean(args.pinned),
            is_active: true,
            is_loading: false,
            lastActiveAt: Date.now(),
            isSleeping: false,
          });
          state.snapshot.active_tab_id = id;
          return state.snapshot;
        }
        case "navigate_tab": {
          const tab = state.snapshot.tabs.find((t) => t.id === args.tabId);
          if (tab) { tab.url = String(args.input ?? tab.url); tab.title = String(args.input ?? tab.title); }
          return state.snapshot;
        }
        case "activate_tab":
        case "close_tab":
        case "set_split_tabs":
        case "reload_tab":
        case "go_back_tab":
        case "go_forward_tab":
        case "create_space":
        case "set_tab_pinned":
        case "sleep_tab":
          return state.snapshot;
        case "respond_to_permission":
        case "clear_downloads":
        case "reveal_download":
        case "open_download":
        case "toggle_global_shield":
        case "toggle_domain_shield":
        case "reset_shield_stats":
        case "add_custom_filter_rule":
          return null;
        default:
          return null;
      }
    },
    transformCallback: () => Math.floor(Math.random() * 100000),
    convertFileSrc: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
  };

  (window as unknown as { __TAURI_EVENT_PLUGIN_INTERNALS__: unknown }).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: () => {},
  };
}

export const test = base.extend<{ tauriMockOptions: TauriMockOptions }>({
  tauriMockOptions: [{}, { option: true }],
  page: async ({ page, tauriMockOptions }, runFixture) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const requestFailures: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") consoleErrors.push(`[${msg.type()}] ${msg.text()}`);
    });
    page.on("pageerror", (err) => pageErrors.push(String(err)));
    page.on("requestfailed", (req) => {
      const failure = req.failure()?.errorText ?? "unknown";
      if (failure.includes("ERR_ABORTED")) return;
      requestFailures.push(`${failure} ${req.url()}`);
    });

    await page.addInitScript(mockTauriScript, tauriMockOptions);
    await runFixture(page);

    expect(pageErrors, `Unhandled page errors:\n${pageErrors.join("\n")}`).toEqual([]);
    expect(consoleErrors, `Console errors/warnings:\n${consoleErrors.join("\n")}`).toEqual([]);
    expect(requestFailures, `Request failures:\n${requestFailures.join("\n")}`).toEqual([]);
  },
});

export { expect } from "@playwright/test";
