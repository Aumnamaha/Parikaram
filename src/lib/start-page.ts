/**
 * The spatial start canvas lives at an internal URL, so a tab can *be* the
 * dashboard the same way it can be a web page. The Rust sync skips native
 * child webviews for this URL, which is what lets the React canvas render.
 */
export const START_URL = "parikaram://start";

export function isStartUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return url.trim().toLowerCase() === START_URL;
}

/** Display label for the omnibox when the active tab is the start canvas. */
export function displayUrl(url: string): string {
  return isStartUrl(url) ? "" : url;
}
