import { useState } from "react";
import {
  Bell,
  Camera,
  Clipboard,
  MapPin,
  Mic,
  Monitor,
  Music,
  ShieldCheck,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { PermissionRequest } from "../types/permissions";

interface PermissionPromptProps {
  request: PermissionRequest;
  busy?: boolean;
  onRespond: (decision: "allow" | "deny", persist: boolean) => void;
}

const PERMISSIONS: Record<string, { icon: LucideIcon; label: string }> = {
  microphone: { icon: Mic, label: "your microphone" },
  camera: { icon: Camera, label: "your camera" },
  geolocation: { icon: MapPin, label: "your location" },
  notifications: { icon: Bell, label: "notifications" },
  "clipboard-read": { icon: Clipboard, label: "your clipboard" },
  "display-capture": { icon: Monitor, label: "your screen" },
  midi: { icon: Music, label: "MIDI devices" },
};

/**
 * Glass permission pill for the active page.
 *
 * Mounted as its own strip above the page surface, never floating over it: a
 * native child webview is painted on top of every React pixel inside the
 * viewport, so anything that must stay visible and clickable lives outside it.
 */
export function PermissionPrompt({ request, busy = false, onRespond }: PermissionPromptProps) {
  const [remember, setRemember] = useState(true);
  const { icon: Icon, label } = PERMISSIONS[request.permission] ?? {
    icon: ShieldCheck,
    label: request.permission,
  };
  const host = request.origin.replace(/^https?:\/\//, "");

  return (
    <div className="flex shrink-0 items-center justify-center px-2 pb-1.5 pt-1">
      <div
        role="dialog"
        aria-label={`Permission request from ${host}`}
        className="glass edge-light animate-rise flex w-full max-w-[520px] items-center gap-2 rounded-full bg-[var(--glass-strong)] px-3 py-1"
      >
        <Icon size={13} className="shrink-0 text-[var(--accent)]" aria-hidden="true" />

        <span className="mono min-w-0 flex-1 truncate text-[11px] text-[var(--text-secondary)]">
          <span className="text-[var(--text-primary)]">{host}</span> wants {label}
        </span>

        <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[10px] text-[var(--text-muted)]">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
            className="h-3 w-3 accent-[var(--accent)]"
          />
          Remember
        </label>

        <button
          type="button"
          onClick={() => onRespond("deny", remember)}
          disabled={busy}
          aria-label={`Block ${label} for ${host}`}
          className="shrink-0 rounded-full px-2 py-[3px] text-[10.5px] text-rose-400 transition-colors hover:bg-rose-500/15 disabled:opacity-40"
        >
          Block
        </button>
        <button
          type="button"
          onClick={() => onRespond("allow", remember)}
          disabled={busy}
          aria-label={`Allow ${label} for ${host}`}
          className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-[3px] text-[10.5px] font-medium text-emerald-500 transition-colors hover:bg-emerald-500/25 disabled:opacity-40"
        >
          Allow
        </button>
      </div>
    </div>
  );
}
