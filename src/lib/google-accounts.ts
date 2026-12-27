/** Google Workspace / Google web apps that expose the One-Bar multi-account
 * switcher. On these hosts the TopBar renders a native "Accounts" pill that
 * performs YouTube-style SAME-TAB account switching (`/u/<n>/` path rewrite),
 * because Gmail/Drive embed the switcher in a hardened cross-origin
 * `ogs.google.com` iframe whose sandbox strips popups and top-navigation. */
const GOOGLE_WORKSPACE_HOSTS = [
  "mail.google.com",
  "drive.google.com",
  "docs.google.com",
  "sheets.google.com",
  "slides.google.com",
  "calendar.google.com",
  "keep.google.com",
  "meet.google.com",
  "photos.google.com",
];

export function isGoogleWorkspaceUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    return GOOGLE_WORKSPACE_HOSTS.includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Current Google multi-login slot (`/u/<n>/`), defaulting to 0. */
export function getGoogleAccountSlot(url: string): number {
  const match = url.match(/\/u\/(\d+)/);
  return match ? Number(match[1]) : 0;
}

/** Mirrors Rust `rewrite_google_account_slot_url`: rewrites `/u/<n>` to
 * `/u/<slot>`, or inserts `/u/<slot>/` after the app segment when the URL
 * has no slot yet. Only http(s) *.google.com URLs are accepted. */
export function rewriteGoogleAccountSlotUrl(url: string, slot: number): string | null {
  if (!Number.isInteger(slot) || slot < 0 || slot > 9) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== "google.com" && !host.endsWith(".google.com")) return null;
  const trailing = parsed.pathname.endsWith("/");
  let segments = parsed.pathname.split("/").filter((segment) => segment.length > 0);
  let replaced = false;
  for (let i = 0; i < segments.length - 1; i++) {
    if (segments[i] === "u" && /^\d+$/.test(segments[i + 1])) {
      segments[i + 1] = String(slot);
      replaced = true;
      break;
    }
  }
  if (!replaced) {
    const knownAppSegments = [
      "mail", "drive", "docs", "sheets", "slides", "calendar", "keep", "meet", "photos",
    ];
    const prefix = host === "mail.google.com" ? "mail" : host === "drive.google.com" ? "drive" : "";
    const first = segments[0] ?? "";
    const app = knownAppSegments.includes(first) ? first : prefix;
    const inserted: string[] = [];
    if (app) inserted.push(app);
    inserted.push("u", String(slot));
    segments = [...inserted, ...segments];
  }
  let newPath = "/" + segments.join("/");
  if (trailing && !newPath.endsWith("/")) newPath += "/";
  parsed.pathname = newPath;
  return parsed.toString();
}

/** Builds Google's same-tab multi-account URLs - the exact `continue=`
 * round-trip YouTube uses when adding or re-authenticating an account. */
export function buildGoogleAuthContinueUrl(
  kind: "AddSession" | "AccountChooser",
  url: string,
): string {
  return `https://accounts.google.com/${kind}?continue=${encodeURIComponent(url)}`;
}

