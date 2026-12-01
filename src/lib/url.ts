/** Hostname without the leading `www.`, or the raw string when it is not a URL. */
export function getHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
}

/** Favicon URL for a page, or an empty string when the URL cannot be parsed. */
export function getFavicon(url: string): string {
  try {
    return `https://www.google.com/s2/favicons?domain=${new URL(url).hostname}&sz=32`;
  } catch {
    return "";
  }
}
