/** A page waiting for an Allow/Block decision (src-tauri/src/permissions.rs). */
export interface PermissionRequest {
  requestId: string;
  profileId: string;
  origin: string;
  permission: string;
  tabId: string;
  requestedAt: number;
}
