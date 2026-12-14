<p align="center">
  <img src="public/logos/parikaram-mark-transparent.png" alt="Parikaram" width="160" />
</p>

# Parikaram

A lightweight desktop browser and infinite spatial AI research canvas built with Rust, Tauri v2, and OS-native webviews.

**Platform support:** Desktop-first — **Windows 10/11** and **macOS** are the primary, device-tested targets. Linux packages and the iOS/Android Tauri targets are experimental / CI-verified scaffolding rather than device-tested mobile UIs.

![Parikaram Spatial AI Research Canvas](docs/spatial-canvas-preview.svg)

---

## 1. Core Differentiator — Spatial AI Research Canvas (`Ctrl/Cmd+Shift+W`)

Parikaram is built around an **infinite spatial canvas** for AI research, running parallel AI agent cards alongside live browser tabs:

- **Parallel AI agent cards** — open multiple AI conversations as draggable cards on an infinite pan/zoom surface, linked with a Bezier node graph to track research threads.
- **Local & cloud models** — connect to **LM Studio** (`http://127.0.0.1:1234/v1`) and **Ollama** (`http://127.0.0.1:11434/v1`) locally, or any OpenAI-compatible cloud provider (OpenAI, Anthropic, Gemini, OpenRouter).
- **Live browser context** — inject the active tab's content into any agent card; switch between the browser view and the spatial canvas instantly with `Ctrl/Cmd+Shift+W`.
- **Streaming responses** — native Rust SSE streaming client (`src-tauri/src/ai.rs`) with token-by-token rendering, tables, and code blocks on canvas cards.

### Local AI setup

| Provider | Endpoint | Setup |
|----------|----------|-------|
| LM Studio | `http://127.0.0.1:1234/v1` | Start local server (port 1234); Parikaram auto-detects the loaded model |
| Ollama | `http://127.0.0.1:11434/v1` | `ollama pull llama3`, server runs by default |
| Cloud (OpenAI / Anthropic / Gemini / OpenRouter) | provider APIs | API key stored in OS credential storage (see §3) |

---

## 2. Download & Install

Prebuilt installers are published on [GitHub Releases](https://github.com/Aumnamaha/Parikaram/releases):

| Platform | Installer | Notes |
|----------|-----------|-------|
| **Windows 10/11** | `Parikaram_0.3.1_x64-setup.exe` | NSIS setup wizard (recommended) |
| **Windows 10/11** | `Parikaram_0.3.1_x64_en-US.msi` | MSI package for managed deployments |
| **macOS** | `Parikaram_0.3.1_x64.dmg` / `Parikaram_0.3.1_aarch64.dmg` | Intel & Apple Silicon |
| **Linux (experimental)** | `Parikaram_0.3.1_amd64.AppImage`, `.deb` | CI-verified packaging; not device-tested |

> **Unsigned binary notice (Windows):** `Parikaram_0.3.1_x64-setup.exe` and `Parikaram_0.3.1_x64_en-US.msi` are currently **unsigned**. Windows SmartScreen may warn on first launch — click **"More info → Run anyway"** to proceed.

> **Docker note:** the repo's `Dockerfile` / `docker-compose.yml` exist for **reproducible Linux builds and CI verification**. They are not an end-user desktop GUI browsing experience.

After installing, press `Ctrl/Cmd+Shift+A` (or click the ⓘ in the sidebar) to open **About Parikaram** for version, specs, and shortcuts.

---

## 3. Architecture & Engineering Trade-offs

### Why OS-native webviews instead of bundled Chromium

Parikaram uses **Tauri v2** with the OS-native webview on each platform — **WebView2** on Windows and **WKWebView** on macOS — instead of bundling Chromium. This keeps the release binary at **~18.5 MB** with low idle memory usage, versus the hundreds of megabytes a Chromium-bundled browser ships.

Honest trade-offs of this approach:

- **No Chrome Web Store extension runtime** — Tauri webviews cannot load Chrome extensions; Parikaram is not a drop-in replacement for an extension-heavy Chrome workflow.
- **Ad blocking is page-level, not network-layer** — filtering uses the Brave `adblock` Rust engine (EasyList/EasyPrivacy) with cosmetic filtering and scriptlets via request interception, rather than full Chromium network-stack interception. Some ad networks that require deep network-layer blocking may not be fully covered.
- **Desktop-first layout** — the multi-webview layout is designed for desktop; the Linux and iOS/Android Tauri targets are experimental scaffolding, not device-tested UIs.

### Modules

| Module | Path | Description |
|--------|------|-------------|
| Entry Point | `src-tauri/src/lib.rs` | Tauri app setup, module registration, IPC command routing |
| Browser Engine | `src-tauri/src/browser.rs` | Tab/space management, viewport geometry, native WebView sync |
| Persistent Store | `src-tauri/src/store.rs` | SQLite + FTS5 search for profiles, history, bookmarks, notes, tasks, spatial canvas nodes/edges |
| Ad & Tracker Blocker | `src-tauri/src/adblock.rs` | Brave adblock-rust filter engine (EasyList/EasyPrivacy), global + per-domain shield toggles |
| AI Streaming Runtime | `src-tauri/src/ai.rs` | Multi-provider SSE streaming (LM Studio, Ollama, OpenAI, Anthropic, Gemini, OpenRouter) with OS credential storage |

### Credential storage

API keys are stored via the Rust `keyring` crate through Tauri IPC (`set_provider_api_key`) and never touch localStorage or SQLite. Backends per OS:

- **Windows** — Windows Credential Manager
- **macOS** — Keychain
- **Linux** — Secret Service (`libsecret`)

### Frontend components

| Component | Path | Description |
|-----------|------|-------------|
| App | `src/App.tsx` | Main layout manager, keyboard shortcuts, state orchestration |
| Sidebar | `src/components/Sidebar.tsx` | Space navigation + profile switcher footer |
| TopBar | `src/components/TopBar.tsx` | Omnibox, bookmarks bar, shields pill, AI toggle, mode switcher |
| ViewportHost | `src/components/ViewportHost.tsx` | Native WebView child host with ResizeObserver |
| CommandPalette | `src/components/CommandPalette.tsx` | Ctrl/Cmd+K (or Ctrl/Cmd+Shift+Space) launcher with history/bookmark/AI results |
| WorkspaceDrawer | `src/components/WorkspaceDrawer.tsx` | Right-docked History (FTS5 search), Notes, Tasks panel |
| AiSidebar | `src/components/AiSidebar.tsx` | Left-docked AI Assistant sidebar with provider/model switching |
| WorkCanvas | `src/components/WorkCanvas.tsx` | Infinite pan/zoom spatial canvas for parallel AI research cards |

---

## 4. Keyboard Shortcuts (`Ctrl` on Windows/Linux, `Cmd` on macOS)

| Shortcut | Action |
|----------|--------|
| `Ctrl/Cmd+K` | Toggle Command Palette |
| `Ctrl/Cmd+E` | Toggle AI Assistant Sidebar |
| `Ctrl/Cmd+Shift+W` | Switch to Spatial Work Canvas / Browser Mode |
| `Ctrl/Cmd+T` | New tab |
| `Ctrl/Cmd+B` | Toggle sidebar |
| `Ctrl/Cmd+\` | Split view toggle |
| `Ctrl/Cmd+W` | Close active tab |
| `Ctrl/Cmd+L` | Focus omnibox URL bar |
| `Ctrl/Cmd+H` | Open History tab in Workspace Drawer |
| `Ctrl/Cmd+Shift+D` | Toggle Workspace Drawer (History/Notes/Tasks) |
| `Ctrl/Cmd+Shift+Space` | Open Command Palette |
| `Ctrl/Cmd+Shift+A` | About Parikaram (version, specs, shortcuts) |
| `Esc` | Close overlays / exit Zen mode |

---

## 5. Build & Test from Source

### Prerequisites
- [Rust Toolchain](https://rustup.rs/) (MSVC on Windows, clang on macOS)
- [Node.js 18+](https://nodejs.org/)
- WebView2 runtime (Windows 10/11 — preinstalled on Windows 11)

### Development
```bash
# Install frontend dependencies
npm install

# Run dev server with hot reload
npm run tauri dev
```

### Testing
```bash
# TypeScript check
npx tsc --noEmit

# Frontend build
npm run build

# Rust unit + integration tests (42 total: 37 unit + 5 integration)
cargo test --manifest-path src-tauri/Cargo.toml

# Rust release binary
cargo build --release --manifest-path src-tauri/Cargo.toml
```

**Verified test status:** 42 Rust tests — 37 unit tests (browser, store, adblock, ai modules) + 5 end-to-end integration tests. 0 failures, 0 warnings.

### Packaging
```bash
npx tauri build            # Production bundle for current platform (.exe/.msi, .dmg, .AppImage/.deb)
cargo build --release      # Native Rust binary only
```

### Experimental mobile targets (Tauri v2 — CI-verified scaffolding)
```bash
# iOS
npx tauri ios init     # First time setup
npx tauri ios dev      # Run on simulator/device

# Android
npx tauri android init  # First time setup (requires Android SDK)
npx tauri android dev   # Run on emulator/device
```

### DevOps & Releases

CI/CD workflows, branch protection, version syncing, updater signing keys and required GitHub secrets are documented in [`docs/DEVOPS.md`](docs/DEVOPS.md).