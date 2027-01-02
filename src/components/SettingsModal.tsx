import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowUpCircle,
  Download,
  ExternalLink,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { HAS_TAURI } from "../lib/tauri";
import {
  APP_VERSION,
  checkForUpdates,
  formatDate,
  installSignedUpdate,
  openExternalUrl,
  RELEASES_PAGE,
  useUpdaterState,
} from "../lib/updater";
import {
  ACCENTS,
  canDeleteProfile,
  canDeleteSpace,
  SEARCH_ENGINES,
  validateDisplayName,
  type AppSettings,
  type SidebarDensity,
} from "../lib/settings";
import type { BrowserSnapshot } from "../types/browser";
import type { ProfileRecord } from "../types/store";

/* ─────────────────────────────────────────────────────────────────────────
   SettingsModal — glassmorphic settings overlay (tabbed since v0.3.25):
   General & Appearance, Browsing & Search, Spaces & Profiles and the
   v0.3.24 "Updates & Version" section (kept intact). Hides native child
   webviews while open so WebView2 never occludes it.
   ───────────────────────────────────────────────────────────────────────── */

type SettingsTab = "appearance" | "search" | "workspaces" | "updates";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "appearance", label: "General & Appearance" },
  { id: "search", label: "Browsing & Search" },
  { id: "workspaces", label: "Spaces & Profiles" },
  { id: "updates", label: "Updates & Version" },
];

const PROFILE_COLORS = ["#6366f1", "#22d3ee", "#34d399", "#f59e0b", "#fb7185", "#a855f7"] as const;
const SPACE_COLORS = ["#6366f1", "#22d3ee", "#34d399", "#f59e0b", "#fb7185", "#a855f7"] as const;

interface SettingsModalProps {
  onClose: () => void;
  settings: AppSettings;
  onSettingsChange: (next: AppSettings) => void;
  snap: BrowserSnapshot | null;
  profiles: ProfileRecord[];
  activeProfileId: string;
  /** Refreshes the browser snapshot (space list) after space mutations. */
  onRefresh: () => void;
  /** Refreshes the profile list after profile mutations. */
  onProfilesChanged: () => void;
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${
        checked ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--stroke)] bg-[var(--glass-quiet)]"
      }`}
    >
      <span
        className={`absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full transition-all ${
          checked ? "left-[18px] bg-[var(--accent)]" : "left-[3px] bg-[var(--text-muted)]"
        }`}
      />
    </button>
  );
}

function SectionCard({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[12px] border border-[var(--stroke-soft)] bg-[var(--glass-quiet)] p-4">
      <div className="text-[12px] font-semibold text-[var(--text-primary)]">{title}</div>
      {hint && <div className="mt-0.5 text-[10.5px] text-[var(--text-secondary)]">{hint}</div>}
      <div className="mt-3">{children}</div>
    </div>
  );
}

export function SettingsModal({
  onClose,
  settings,
  onSettingsChange,
  snap,
  profiles,
  activeProfileId,
  onRefresh,
  onProfilesChanged,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>("appearance");

  // Keep native webviews out of the way while this overlay is mounted.
  useEffect(() => {
    if (!HAS_TAURI) return;
    invoke("set_overlay_hidden", { hidden: true }).catch(console.error);
    return () => {
      invoke("set_overlay_hidden", { hidden: false }).catch(console.error);
    };
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onClose]);

  const { update, signedVersion, installing, installError } = useUpdaterState();
  const [currentVersion, setCurrentVersion] = useState<string>(APP_VERSION);

  // Running app version, fetched dynamically (native backend first).
  useEffect(() => {
    if (!HAS_TAURI) return;
    let disposed = false;
    void import("@tauri-apps/api/app")
      .then((m) => m.getVersion())
      .then((version) => {
        if (!disposed && version) setCurrentVersion(version);
      })
      .catch(() => {
        if (disposed) return;
        // Fall back to the Rust-reported version when the JS API is absent.
        invoke<{ version: string }>("get_app_info")
          .then((info) => {
            if (!disposed && info?.version) setCurrentVersion(info.version);
          })
          .catch((error) => console.error("Failed to resolve app version:", error));
      });
    return () => {
      disposed = true;
    };
  }, []);

  const checking = update.kind === "checking";
  const available = update.kind === "available";
  const updateVersion = available
    ? update.release.tag_name.replace(/^v/i, "")
    : signedVersion ?? (update.kind === "current" ? update.latest : "");

  const statusText = checking
    ? "Checking…"
    : update.kind === "available"
      ? "Update available: v" + updateVersion
      : update.kind === "current"
        ? "Up to date (v" + update.current + ")"
        : update.kind === "error"
          ? update.message
          : "Idle";

  /* ── Spaces & Profiles manager state ── */
  const [renamingSpaceId, setRenamingSpaceId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [newProfileName, setNewProfileName] = useState("");
  const [newProfileColor, setNewProfileColor] = useState<string>(PROFILE_COLORS[0]);

  const spaces = snap?.spaces ?? [];

  const commitSpaceRename = async (spaceId: string) => {
    const name = renameDraft.trim();
    setRenamingSpaceId(null);
    if (!name || validateDisplayName(name)) return;
    try {
      await invoke("rename_space", { spaceId, name });
      onRefresh();
    } catch (error) {
      console.error("Rename space failed:", error);
    }
  };

  const recolorSpace = async (spaceId: string, color: string) => {
    const space = spaces.find((s) => s.id === spaceId);
    if (!space) return;
    try {
      await invoke("update_space_style", { spaceId, icon: space.icon, color });
      onRefresh();
    } catch (error) {
      console.error("Update space style failed:", error);
    }
  };

  const removeSpace = async (spaceId: string) => {
    const guard = canDeleteSpace(spaces.length);
    if (guard) {
      console.error(guard);
      return;
    }
    try {
      await invoke("delete_space", { spaceId });
      onRefresh();
    } catch (error) {
      console.error("Delete space failed:", error);
    }
  };

  const renameProfile = async (profileId: string) => {
    const name = renameDraft.trim();
    setRenamingSpaceId(null);
    if (!name || validateDisplayName(name)) return;
    try {
      await invoke("rename_profile", { profileId, name });
      onProfilesChanged();
    } catch (error) {
      console.error("Rename profile failed:", error);
    }
  };

  const recolorProfile = async (profile: ProfileRecord, color: string) => {
    try {
      await invoke("update_profile_style", { profileId: profile.id, color, icon: profile.icon || "user" });
      onProfilesChanged();
    } catch (error) {
      console.error("Update profile style failed:", error);
    }
  };

  const removeProfile = async (profile: ProfileRecord) => {
    const guard = canDeleteProfile(profiles.length, profile.id);
    if (guard) {
      console.error(guard);
      return;
    }
    try {
      await invoke("delete_profile", { profileId: profile.id });
      onProfilesChanged();
      if (profile.id === activeProfileId) onRefresh();
    } catch (error) {
      console.error("Delete profile failed:", error);
    }
  };

  const createProfile = async () => {
    if (validateDisplayName(newProfileName)) return;
    try {
      await invoke("create_profile", { name: newProfileName.trim(), accentColor: newProfileColor });
      setNewProfileName("");
      onProfilesChanged();
    } catch (error) {
      console.error("Create profile failed:", error);
    }
  };

  return (
    <div
      className="animate-fade fixed inset-0 z-[80] flex items-center justify-center bg-black/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={onClose}
      style={{ WebkitAppRegion: "no-drag" } as CSSProperties}
    >
      <div
        className="glass relative mx-4 flex max-h-[86vh] w-full max-w-[560px] flex-col overflow-hidden rounded-[18px] border border-white/10 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close settings"
          className="icon-btn absolute right-3.5 top-3.5 z-10 h-7 min-w-7"
        >
          <X size={14} />
        </button>

        <div className="shrink-0 px-6 pt-5">
          <h2 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">Settings</h2>
          <div className="mt-3 flex flex-wrap gap-1" role="tablist" aria-label="Settings sections">
            {TABS.map((entry) => (
              <button
                key={entry.id}
                role="tab"
                aria-selected={tab === entry.id}
                onClick={() => setTab(entry.id)}
                className={`rounded-full px-3 py-1.5 text-[10.5px] font-medium transition-colors ${
                  tab === entry.id
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-4">
          {tab === "appearance" && (
            <>
              <SectionCard title="Global Accent Theme" hint="Tints highlights, buttons and focus rings across the app.">
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENTS.map((preset) => (
                    <button
                      key={preset.id}
                      onClick={() => onSettingsChange({ ...settings, accent: preset.id })}
                      aria-label={`${preset.label} accent`}
                      aria-pressed={settings.accent === preset.id}
                      title={preset.label}
                      className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] transition-colors ${
                        settings.accent === preset.id
                          ? "border-white/25 bg-[var(--glass-hover)] text-[var(--text-primary)]"
                          : "border-[var(--stroke-soft)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ background: `linear-gradient(135deg, ${preset.accent}, ${preset.accent2})` }}
                      />
                      {preset.label}
                    </button>
                  ))}
                </div>
              </SectionCard>

              <SectionCard title="New Tab Ambient Backdrop" hint="Show or hide the Daily Spotlight photo wallpaper behind the start canvas.">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {settings.newTabWallpaper ? "Wallpaper enabled" : "Wallpaper hidden"}
                  </span>
                  <Toggle
                    checked={settings.newTabWallpaper}
                    onChange={(next) => onSettingsChange({ ...settings, newTabWallpaper: next })}
                    label="New tab wallpaper"
                  />
                </div>
              </SectionCard>

              <SectionCard title="Sidebar Rail Density" hint="Compact tightens the workspace rail width and row spacing.">
                <div className="flex items-center gap-2">
                  {(["comfortable", "compact"] as SidebarDensity[]).map((option) => (
                    <button
                      key={option}
                      onClick={() => onSettingsChange({ ...settings, sidebarDensity: option })}
                      aria-pressed={settings.sidebarDensity === option}
                      className={`rounded-[10px] border px-3 py-1.5 text-[11px] capitalize transition-colors ${
                        settings.sidebarDensity === option
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--stroke-soft)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </SectionCard>
            </>
          )}

          {tab === "search" && (
            <>
              <SectionCard
                title="Default Search Engine"
                hint="Used by the URL bar whenever you type a plain-text search."
              >
                <div className="grid grid-cols-2 gap-2">
                  {SEARCH_ENGINES.map((engine) => (
                    <button
                      key={engine.id}
                      onClick={() => onSettingsChange({ ...settings, searchEngine: engine.id })}
                      aria-pressed={settings.searchEngine === engine.id}
                      className={`flex items-center gap-2 rounded-[10px] border px-3 py-2 text-[11px] transition-colors ${
                        settings.searchEngine === engine.id
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--stroke-soft)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Search size={11} />
                      {engine.label}
                    </button>
                  ))}
                </div>
              </SectionCard>

              <SectionCard title="Default Shield Tracker Blocking" hint="Tracker blocking state applied when Parikaram launches.">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    <Shield size={11} />
                    {settings.shieldDefault ? "Blocking enabled by default" : "Blocking off by default"}
                  </span>
                  <Toggle
                    checked={settings.shieldDefault}
                    onChange={(next) => onSettingsChange({ ...settings, shieldDefault: next })}
                    label="Default shield tracker blocking"
                  />
                </div>
              </SectionCard>
            </>
          )}

          {tab === "workspaces" && (
            <>
              <SectionCard title="Spaces" hint="Rename, recolor or delete any Space. The last remaining Space is protected.">
                <div className="space-y-1.5">
                  {spaces.map((space) => (
                    <div
                      key={space.id}
                      className="flex items-center gap-2 rounded-[10px] border border-[var(--stroke-soft)] px-2.5 py-1.5"
                    >
                      <span
                        className="flex h-5 w-5 items-center justify-center rounded text-[10px]"
                        style={{ color: space.color }}
                      >
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: space.color }} />
                      </span>
                      {renamingSpaceId === `space:${space.id}` ? (
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void commitSpaceRename(space.id);
                            if (e.key === "Escape") setRenamingSpaceId(null);
                          }}
                          aria-label={`Rename ${space.name}`}
                          className="field h-6 min-w-0 flex-1 !text-[11px]"
                          autoFocus
                        />
                      ) : (
                        <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--text-primary)]">
                          {space.name}
                          {space.id === snap?.active_space_id && (
                            <span className="mono ml-1.5 text-[9px] uppercase tracking-widest text-[var(--text-muted)]">active</span>
                          )}
                        </span>
                      )}
                      <span className="flex items-center gap-1">
                        {SPACE_COLORS.map((color) => (
                          <button
                            key={color}
                            onClick={() => void recolorSpace(space.id, color)}
                            aria-label={`Recolor ${space.name} to ${color}`}
                            title={color}
                            className={`h-3.5 w-3.5 rounded-full border transition-transform hover:scale-110 ${
                              space.color.toLowerCase() === color ? "border-white/70" : "border-white/15"
                            }`}
                            style={{ backgroundColor: color }}
                          />
                        ))}
                        <button
                          onClick={() => {
                            setRenameDraft(space.name);
                            setRenamingSpaceId(`space:${space.id}`);
                          }}
                          aria-label={`Rename ${space.name}`}
                          title="Rename Space"
                          className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil size={9} />
                        </button>
                        <button
                          onClick={() => void removeSpace(space.id)}
                          disabled={spaces.length <= 1}
                          aria-label={`Delete ${space.name}`}
                          title={spaces.length <= 1 ? "Cannot delete the only remaining Space" : "Delete Space and its tabs"}
                          className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-rose-500/20 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <Trash2 size={9} />
                        </button>
                      </span>
                    </div>
                  ))}
                  {spaces.length === 0 && (
                    <p className="text-[11px] text-[var(--text-muted)]">No spaces loaded yet.</p>
                  )}
                </div>
              </SectionCard>

              <SectionCard title="Profiles" hint="Create, rename, recolor or delete profiles. Default and the last profile are protected.">
                <div className="space-y-1.5">
                  {profiles.map((profile) => (
                    <div
                      key={profile.id}
                      className="flex items-center gap-2 rounded-[10px] border border-[var(--stroke-soft)] px-2.5 py-1.5"
                    >
                      <span
                        className="h-3.5 w-3.5 flex-shrink-0 rounded-full border border-white/15"
                        style={{ backgroundColor: profile.accent_color }}
                      />
                      {renamingSpaceId === `profile:${profile.id}` ? (
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void renameProfile(profile.id);
                            if (e.key === "Escape") setRenamingSpaceId(null);
                          }}
                          aria-label={`Rename ${profile.name}`}
                          className="field h-6 min-w-0 flex-1 !text-[11px]"
                          autoFocus
                        />
                      ) : (
                        <span className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--text-primary)]">
                          {profile.name}
                          {profile.id === activeProfileId && (
                            <span className="mono ml-1.5 text-[9px] uppercase tracking-widest text-[var(--text-muted)]">active</span>
                          )}
                        </span>
                      )}
                      <span className="flex items-center gap-1">
                        <label
                          className="relative flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--glass-hover)]"
                          title="Change accent color"
                        >
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-white/20"
                            style={{ backgroundColor: profile.accent_color }}
                          />
                          <input
                            type="color"
                            value={profile.accent_color}
                            onChange={(e) => void recolorProfile(profile, e.target.value)}
                            aria-label={`Accent color of ${profile.name}`}
                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                          />
                        </label>
                        <button
                          onClick={() => {
                            setRenameDraft(profile.name);
                            setRenamingSpaceId(`profile:${profile.id}`);
                          }}
                          aria-label={`Rename ${profile.name}`}
                          title="Rename profile"
                          className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil size={9} />
                        </button>
                        <button
                          onClick={() => void removeProfile(profile)}
                          disabled={profile.id === "default" || profiles.length <= 1}
                          aria-label={`Delete ${profile.name}`}
                          title={
                            profile.id === "default"
                              ? "The Default profile cannot be deleted"
                              : profiles.length <= 1
                                ? "Cannot delete the last remaining profile"
                                : "Delete profile and all of its data"
                          }
                          className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-rose-500/20 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <Trash2 size={9} />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="text"
                    value={newProfileName}
                    onChange={(e) => setNewProfileName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void createProfile();
                    }}
                    placeholder="New profile name…"
                    aria-label="New profile name"
                    className="field h-7 min-w-0 flex-1 !text-[11px]"
                  />
                  <span className="flex items-center gap-1">
                    {PROFILE_COLORS.map((color) => (
                      <button
                        key={color}
                        onClick={() => setNewProfileColor(color)}
                        aria-label={`Use accent ${color}`}
                        title={color}
                        className={`h-3.5 w-3.5 rounded-full border transition-transform hover:scale-110 ${
                          newProfileColor === color ? "border-white/70 ring-1 ring-white/40" : "border-white/15"
                        }`}
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </span>
                  <button
                    onClick={() => void createProfile()}
                    disabled={!!validateDisplayName(newProfileName)}
                    className="btn-accent flex h-7 items-center gap-1 !text-[10.5px] disabled:opacity-50"
                  >
                    <UserPlus size={10} /> Add
                  </button>
                </div>
              </SectionCard>
            </>
          )}

          {tab === "updates" && (
            /* Updates & Version — kept intact from v0.3.24. */
            <div className="rounded-[12px] border border-[var(--stroke-soft)] bg-[var(--glass-quiet)] p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[12px] font-semibold text-[var(--text-primary)]">Updates &amp; Version</div>
                  <div className="mt-0.5 text-[10.5px] text-[var(--text-secondary)]">
                    Parikaram checks GitHub Releases automatically on launch.
                  </div>
                </div>
                <span className="mono shrink-0 rounded-full border border-[var(--stroke)] bg-[var(--glass-hover)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
                  v{currentVersion}
                </span>
              </div>

              <div className="mt-3 flex items-center gap-2 text-[10.5px] text-[var(--text-secondary)]" role="status">
                {checking && <LoaderCircle size={12} className="animate-spin" aria-hidden="true" />}
                {available && <ArrowUpCircle size={12} className="text-emerald-400" aria-hidden="true" />}
                <span className={update.kind === "error" ? "text-rose-300" : available ? "text-emerald-300" : ""}>
                  {statusText}
                </span>
                {available && update.kind === "available" && update.release.published_at && (
                  <span className="text-[var(--text-muted)]">· Released {formatDate(update.release.published_at)}</span>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void checkForUpdates()}
                  disabled={checking}
                  className="flex items-center gap-1.5 rounded-[10px] border border-[var(--stroke)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  <RefreshCw size={12} className={checking ? "animate-spin" : ""} />
                  Check for Updates
                </button>
                {available &&
                  (signedVersion ? (
                    <button
                      type="button"
                      onClick={() => void installSignedUpdate()}
                      disabled={installing}
                      className="flex items-center gap-1.5 rounded-[10px] bg-emerald-500/15 px-3 py-1.5 text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-60"
                    >
                      {installing ? <LoaderCircle size={12} className="animate-spin" /> : <ArrowUpCircle size={12} />}
                      {installing ? "Installing update…" : "Install & Restart (v" + signedVersion + ")"}
                    </button>
                  ) : update.asset ? (
                    <button
                      type="button"
                      onClick={() => openExternalUrl(update.asset!.browser_download_url)}
                      className="flex items-center gap-1.5 rounded-[10px] bg-emerald-500/15 px-3 py-1.5 text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20"
                    >
                      <Download size={12} />
                      Download Update
                    </button>
                  ) : null)}
                <button
                  type="button"
                  onClick={() =>
                    openExternalUrl(update.kind === "available" ? update.release.html_url : RELEASES_PAGE)
                  }
                  className="flex items-center gap-1 text-[10px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-secondary)]"
                >
                  GitHub Releases <ExternalLink size={10} />
                </button>
              </div>

              {installError && (
                <p className="mt-2 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-[9.5px] leading-relaxed text-rose-300">
                  {installError}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end border-t border-[var(--stroke-soft)] px-6 py-3">
          <button onClick={onClose} className="btn-soft h-7 !text-[11px]">
            <Plus size={0} className="hidden" />
            Done
          </button>
        </div>
      </div>
    </div>
  );
}