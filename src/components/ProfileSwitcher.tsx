import { useState, useRef, useEffect } from "react";
import { ChevronDown, Paintbrush, Pencil, Trash2, UserPlus } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { ProfileRecord } from "../types/store";
import type { DragRegionStyle } from "../types/style";
import { canDeleteProfile, validateDisplayName } from "../lib/settings";

interface ProfileSwitcherProps {
  profiles: ProfileRecord[];
  activeProfileId: string;
  onSwitch: (profileId: string) => void;
  onCreateNew: () => void;
  /** Reloads the profile list after create / rename / style / delete (v0.3.25). */
  onProfilesChanged?: () => void;
}

/** Profile avatar colors offered by the inline pickers (v0.3.25). */
const PROFILE_COLORS = ["#6366f1", "#22d3ee", "#34d399", "#f59e0b", "#fb7185", "#a855f7"] as const;

/**
 * Bottom-left profile switcher. Besides switching, each row exposes inline
 * Rename (Enter saves, Esc cancels), an accent color swatch and Delete —
 * the seeded `default` profile and the last remaining profile are protected
 * (v0.3.25).
 */
export function ProfileSwitcher({
  profiles,
  activeProfileId,
  onSwitch,
  onCreateNew,
  onProfilesChanged,
}: ProfileSwitcherProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState<string>(PROFILE_COLORS[0]);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) || profiles[0];

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setShowCreate(false);
        setRenamingId(null);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const afterProfilesChanged = () => {
    onProfilesChanged?.();
  };

  const handleCreate = async () => {
    if (validateDisplayName(newName)) return;
    await invoke("create_profile", { name: newName.trim(), accentColor: newColor })
      .then(() => {
        setNewName("");
        setShowCreate(false);
        afterProfilesChanged();
      })
      .catch((error) => console.error("Create profile failed:", error));
  };

  const handleSwitch = async (profileId: string) => {
    setIsOpen(false);
    setShowCreate(false);
    setRenamingId(null);
    await invoke("switch_profile", { profileId })
      .then(() => {
        onSwitch(profileId);
      })
      .catch((error) => console.error("Switch profile failed:", error));
  };

  const commitRename = async (profileId: string) => {
    const name = renameDraft.trim();
    setRenamingId(null);
    if (!name || validateDisplayName(name)) return;
    await invoke("rename_profile", { profileId, name })
      .then(afterProfilesChanged)
      .catch((error) => console.error("Rename profile failed:", error));
  };

  const applyColor = async (profile: ProfileRecord, color: string) => {
    await invoke("update_profile_style", {
      profileId: profile.id,
      color,
      icon: profile.icon || "user",
    })
      .then(afterProfilesChanged)
      .catch((error) => console.error("Update profile style failed:", error));
  };

  const handleDelete = async (profile: ProfileRecord) => {
    const guard = canDeleteProfile(profiles.length, profile.id);
    if (guard) {
      console.error(guard);
      return;
    }
    await invoke("delete_profile", { profileId: profile.id })
      .then(() => {
        afterProfilesChanged();
        // Deleting the active profile switches the app back to Default.
        if (profile.id === activeProfileId) onSwitch("default");
      })
      .catch((error) => console.error("Delete profile failed:", error));
  };

  const deleteBlocked = (profile: ProfileRecord) =>
    profile.id === "default" || profiles.length <= 1;

  return (
    <div ref={dropdownRef} className="relative">
      <button
        onClick={() => setIsOpen((p) => !p)}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label={`Switch profile, current: ${activeProfile?.name ?? "Default"}`}
        className="flex w-full items-center gap-2 rounded-[10px] border border-[var(--stroke-soft)] bg-[var(--glass-quiet)] px-2 py-1.5 transition-colors duration-200 hover:border-[var(--stroke)] hover:bg-[var(--glass-hover)]"
        style={{ WebkitAppRegion: "no-drag" } as DragRegionStyle}
      >
        <div
          className="relative h-6 w-6 flex-shrink-0 rounded-full border border-white/15"
          style={{
            background: `radial-gradient(120% 120% at 30% 20%, ${activeProfile?.accent_color ?? "#6366f1"}, color-mix(in srgb, ${activeProfile?.accent_color ?? "#6366f1"} 45%, #0b0d16))`,
            boxShadow: `0 0 12px -2px color-mix(in srgb, ${activeProfile?.accent_color ?? "#6366f1"} 65%, transparent)`,
          }}
        />
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <span className="text-[9px] uppercase tracking-[0.18em] text-[var(--text-muted)]">Profile</span>
          <span className="w-full truncate text-left text-[11.5px] font-medium text-[var(--text-primary)]">
            {activeProfile?.name || "Default"}
          </span>
        </span>
        <ChevronDown
          size={12}
          className={`flex-shrink-0 text-[var(--text-muted)] transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
        />
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-label="Profiles"
          className="glass edge-light animate-rise absolute bottom-full left-0 right-0 z-50 mb-2 overflow-hidden bg-[var(--glass-strong)]"
          style={{ WebkitAppRegion: "no-drag" } as DragRegionStyle}
        >
          <div className="max-h-60 overflow-y-auto py-1">
            {profiles.map((p) => (
              <div
                key={p.id}
                className={`group/profile flex w-full items-center gap-1.5 px-2 py-1 text-[11.5px] transition-colors ${
                  p.id === activeProfileId
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--glass-quiet)] hover:text-[var(--text-primary)]"
                }`}
              >
                {renamingId === p.id ? (
                  <input
                    type="text"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void commitRename(p.id);
                      if (e.key === "Escape") setRenamingId(null);
                    }}
                    aria-label={`Rename ${p.name}`}
                    title="Enter to save · Esc to cancel"
                    className="field h-6 min-w-0 flex-1 !text-[11px]"
                    autoFocus
                  />
                ) : (
                  <button
                    role="menuitem"
                    onClick={() => handleSwitch(p.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    title={`Switch to ${p.name}`}
                  >
                    <span
                      className="h-3.5 w-3.5 flex-shrink-0 rounded-full border border-white/15"
                      style={{ backgroundColor: p.accent_color }}
                    />
                    <span className="truncate">{p.name}</span>
                    {p.id === activeProfileId && (
                      <span className="mono ml-auto text-[9px] uppercase tracking-widest opacity-60">active</span>
                    )}
                  </button>
                )}
                {renamingId !== p.id && (
                  <span className="flex flex-shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/profile:opacity-100 focus-within:opacity-100">
                    <button
                      onClick={() => {
                        setRenameDraft(p.name);
                        setRenamingId(p.id);
                      }}
                      aria-label={`Rename ${p.name}`}
                      title="Rename profile"
                      className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil size={9} />
                    </button>
                    <label
                      className="relative flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                      title="Change accent color"
                    >
                      <Paintbrush size={9} />
                      <input
                        type="color"
                        value={p.accent_color}
                        onChange={(e) => void applyColor(p, e.target.value)}
                        aria-label={`Accent color of ${p.name}`}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      />
                    </label>
                    <button
                      onClick={() => void handleDelete(p)}
                      disabled={deleteBlocked(p)}
                      aria-label={`Delete ${p.name}`}
                      title={
                        p.id === "default"
                          ? "The Default profile cannot be deleted"
                          : profiles.length <= 1
                            ? "Cannot delete the last remaining profile"
                            : "Delete profile and all of its data"
                      }
                      className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-rose-500/20 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[var(--text-muted)]"
                    >
                      <Trash2 size={9} />
                    </button>
                  </span>
                )}
              </div>
            ))}
            {profiles.length === 0 && (
              <p className="px-2.5 py-2 text-[11px] text-[var(--text-muted)]">No profiles yet</p>
            )}
          </div>

          {!showCreate ? (
            <button
              onClick={() => setShowCreate(true)}
              className="flex w-full items-center gap-2 border-t border-[var(--stroke-soft)] px-2.5 py-2 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-quiet)] hover:text-[var(--text-primary)]"
            >
              <UserPlus size={11} /> New profile
            </button>
          ) : (
            <div className="space-y-1.5 border-t border-[var(--stroke-soft)] px-2.5 py-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Profile name…"
                aria-label="New profile name"
                className="field text-[11px]"
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleCreate();
                  if (e.key === "Escape") setShowCreate(false);
                }}
                autoFocus
              />
              <div className="flex items-center gap-1.5">
                {PROFILE_COLORS.map((color) => (
                  <button
                    key={color}
                    onClick={() => setNewColor(color)}
                    aria-label={`Use accent ${color}`}
                    title={color}
                    className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                      newColor === color ? "border-white/70 ring-1 ring-white/40" : "border-white/15"
                    }`}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
              <div className="flex gap-1">
                <button onClick={handleCreate} disabled={!!validateDisplayName(newName)} className="btn-accent h-6 flex-1 !text-[10.5px] disabled:opacity-50">
                  Create
                </button>
                <button
                  onClick={() => {
                    setShowCreate(false);
                    setNewName("");
                  }}
                  className="btn-soft h-6 !text-[10.5px]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <button
            onClick={() => onCreateNew()}
            className="flex w-full items-center gap-2 border-t border-[var(--stroke-soft)] px-2.5 py-1.5 text-[10px] text-[var(--text-muted)] transition-colors hover:bg-[var(--glass-quiet)] hover:text-[var(--text-secondary)]"
          >
            <UserPlus size={10} /> Quick create profile
          </button>
        </div>
      )}
    </div>
  );
}