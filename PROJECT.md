# Parikaram

A lightweight desktop browser and infinite spatial AI research canvas built with Rust, Tauri v2, and OS-native webviews.

Built on **`Tauri v2 + Rust`** (OS-native webviews: WebView2 on Windows, WKWebView on macOS), **`React 19 + TypeScript 5`**, **`Tailwind CSS v4`**.

**Platform status:** Desktop-first — Windows 10/11 and macOS are the primary, device-tested targets. Linux packages and the iOS/Android Tauri targets are experimental / CI-verified scaffolding rather than device-tested mobile UIs.

## Architecture & Trade-offs

- OS-native webviews via Tauri v2 keep the release binary at ~18.5 MB with low idle memory, instead of bundling Chromium.
- Trade-offs: no Chrome Web Store extension runtime; ad blocking is page-level/cosmetic + scriptlets via the Brave `adblock` Rust engine rather than full Chromium network-layer interception; desktop-first multi-webview layout.
- API keys stored via the Rust `keyring` crate: Windows Credential Manager, macOS Keychain, and Linux Secret Service (`libsecret`). Keys never touch localStorage or SQLite.
- `Dockerfile` / `docker-compose.yml` exist for reproducible Linux builds and CI verification, not end-user desktop GUI browsing.
- Verified test status: 42 Rust tests — 37 unit + 5 end-to-end integration. 0 failures, 0 warnings.

## Build Phases - Granular Tracker

### Phase 1: Cross-Platform Scaffold (`7f4ba4a`)
- [x] 1.1 Tauri v2 + Rust + React 19 + TypeScript + Tailwind v4 project layout
- [x] 1.2 Multi-target crate config (staticlib, cdylib, rlib) & Windows/macOS capabilities

### Phase 2: Native Multi-WebView Browser Engine
- [x] 2.1 Rust BrowserState manager, URL/search normalizer, split-view rect solver & child Webview commands
- [x] 2.2 React vertical sidebar tabs, workspaces/spaces, pinned tabs, split-view frame & Ctrl+Shift+Space command launcher

### Phase 3: Local-First SQLite + FTS5 Store
- [x] 3.1 Bundled SQLite + FTS5 schema (spaces, tabs, history, bookmarks, notes, tasks, profiles) & Rust IPC
- [x] 3.2 React History search, Bookmarks bar, Notes & Tasks side drawer, and Profile switcher

### Phase 4: Native Rust Network & Ad/Tracker Blocker
- [x] 4.1 Pure-Rust Adblock-Plus filter engine (regex-based) + request interception + per-domain shield toggle & blocked counter

### Phase 5: Multi-Provider & Local AI Sidebar (Ctrl+E)
- [x] 5.1 Rust streaming SSE client for LM Studio (127.0.0.1:1234/v1), Ollama & cloud APIs + OS Keychain storage
- [x] 5.2 React AI Assistant sidebar (Ctrl+E) with active-tab context injection, model switcher & OS Keychain API key management

### Phase 6: Infinite Spatial Work Mode Canvas & Mobile Packaging
- [x] 6.1 Pan/zoom spatial Work Canvas with parallel AI agent web cards, tables & code blocks
- [x] 6.2 End-to-end test suite (42 tests: 37 unit + 5 integration), cross-platform bundle config (Windows/macOS verified; Linux/iOS/Android experimental CI scaffolding), and release build verification
