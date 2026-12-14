import type { CSSProperties } from "react";

/**
 * React's CSSProperties plus the window-drag region property that Tauri's
 * WebView2 titlebar and Electron-style chrome honour on Windows.
 */
export type DragRegionStyle = CSSProperties & { WebkitAppRegion?: "drag" | "no-drag" };
