import { formatShortcut } from "../utils/shortcuts";

export function ShortcutBadge({ keys, className = "" }: { keys: string[]; className?: string }) {
  return (
    <kbd className={`font-mono text-[11px] border border-white/10 bg-white/5 rounded px-1.5 py-0.5 ${className}`}>
      {formatShortcut(keys)}
    </kbd>
  );
}
