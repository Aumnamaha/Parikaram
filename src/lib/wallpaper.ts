import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { HAS_TAURI } from "./tauri";

/** The single daily Spotlight image the backend keeps on disk. */
export interface WallpaperState {
  date: string;
  title: string;
  copyright: string;
  image_path: string;
}

const WALLPAPER_UPDATED_EVENT = "wallpaper-updated";

/**
 * Local file URL for the image. The date cache-buster makes the webview reload
 * the file after an overwrite instead of reusing the old bitmap.
 */
export function wallpaperUrl(wallpaper: WallpaperState): string {
  return `${convertFileSrc(wallpaper.image_path)}?d=${wallpaper.date}`;
}

export async function getDailyWallpaper(): Promise<WallpaperState | null> {
  if (!HAS_TAURI) return null;
  return invoke<WallpaperState | null>("get_daily_wallpaper");
}

/** Subscribe to the daily refresh. Returns an unsubscribe function. */
export function onWallpaperUpdated(handler: (wallpaper: WallpaperState) => void): () => void {
  if (!HAS_TAURI) return () => {};
  let unlisten: UnlistenFn | null = null;
  let cancelled = false;
  listen<WallpaperState>(WALLPAPER_UPDATED_EVENT, (event) => handler(event.payload))
    .then((stop) => {
      if (cancelled) stop();
      else unlisten = stop;
    })
    .catch(console.error);
  return () => {
    cancelled = true;
    unlisten?.();
  };
}
