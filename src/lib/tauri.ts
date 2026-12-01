/**
 * True inside the Tauri shell. The same UI is served by plain Vite for design
 * review, where `invoke` has no backend — callers use this to skip IPC instead
 * of logging a failure on every render.
 */
export const HAS_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;
