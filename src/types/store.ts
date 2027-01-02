/** TypeScript interfaces matching src-tauri/src/store.rs serde structs */

export interface ProfileRecord {
  id: string;
  name: string;
  accent_color: string;
  /** Avatar icon key (added in v0.3.25; older rows default to `user`). */
  icon: string;
  created_at: number;
}

export interface HistoryEntry {
  id: number;
  profile_id: string;
  url: string;
  title: string;
  visit_count: number;
  visited_at: number;
}

export interface BookmarkEntry {
  id: string;
  profile_id: string;
  space_id: string | null;
  title: string;
  url: string;
  created_at: number;
}

export interface NoteEntry {
  id: string;
  profile_id: string;
  title: string;
  content: string;
  updated_at: number;
}

export interface TaskEntry {
  id: string;
  profile_id: string;
  title: string;
  completed: boolean;
  due_label: string | null;
  created_at: number;
}

export type DrawerTab = "history" | "notes" | "tasks";

/** Shield / ad blocker types */
export interface BlockedEvent {
  url: string;
  domain: string;
  tab_id: string | null;
  timestamp: number;
}

/** Deduplicated per-domain block counts (src-tauri BlockedDomainCount). */
export interface BlockedDomainCount {
  domain: string;
  count: number;
  last_url: string;
}

export interface ShieldStatus {
  enabled: boolean;
  active_domain: string;
  active_domain_enabled: boolean;
  total_blocked: number;
  active_tab_blocked: number;
  disabled_domains: string[];
  custom_rules_count: number;
  recent_blocked: BlockedEvent[];
  /** Deduplicated per-domain hit counts, highest first (optional for older backends). */
  blocked_by_domain?: BlockedDomainCount[];
}

/** Live WebView2 download progress (src-tauri/src/browser.rs DownloadProgressPayload) */
export interface DownloadProgressPayload {
  phase: "started" | "progress" | "completed" | "interrupted";
  fileName: string;
  url: string;
  savePath: string;
  receivedBytes: number;
  totalBytes: number;
  progressPercent: number;
  autoOpen: boolean;
  timestampMs: number;
}

/** Download manager (src-tauri/src/store.rs DownloadRecord) */
export type DownloadStatus = "in_progress" | "completed" | "failed";

export interface DownloadRecord {
  id: string;
  profileId: string;
  fileName: string;
  url: string;
  destinationPath: string;
  status: DownloadStatus;
  createdAt: number;
}
