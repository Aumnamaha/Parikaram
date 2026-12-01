import { useState, useRef, useEffect } from "react";
import { ChevronDown, UserPlus } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { ProfileRecord } from "../types/store";
import type { DragRegionStyle } from "../types/style";

interface ProfileSwitcherProps {
  profiles: ProfileRecord[];
  activeProfileId: string;
  onSwitch: (profileId: string) => void;
  onCreateNew: () => void;
}

export function ProfileSwitcher({ profiles, activeProfileId, onSwitch, onCreateNew }: ProfileSwitcherProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) || profiles[0];

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setShowCreate(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    await invoke("create_profile", { name: newName.trim(), accentColor: "#6366f1" })
      .then(() => {
        setNewName("");
        setShowCreate(false);
      })
      .catch(console.error);
  };

  const handleSwitch = async (profileId: string) => {
    setIsOpen(false);
    setShowCreate(false);
    await invoke("switch_profile", { profileId })
      .then(() => {
        onSwitch(profileId);
      })
      .catch(console.error);
  };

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
          <div className="max-h-52 overflow-y-auto py-1">
            {profiles.map((p) => (
              <button
                key={p.id}
                role="menuitem"
                onClick={() => handleSwitch(p.id)}
                className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-[11.5px] transition-colors ${
                  p.id === activeProfileId
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--glass-quiet)] hover:text-[var(--text-primary)]"
                }`}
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
                }}
                autoFocus
              />
              <div className="flex gap-1">
                <button onClick={handleCreate} className="btn-accent h-6 flex-1 !text-[10.5px]">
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
