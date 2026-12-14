import type { KeyboardEvent as ReactKeyboardEvent } from "react";

function isMacOS(): boolean {
  if (typeof navigator === "undefined") return false;
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform;
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function formatShortcut(keys: string[]): string {
  const mac = isMacOS();
  const modifiers: Record<string, string> = mac
    ? { Mod: "⌘", Shift: "⇧", Alt: "⌥" }
    : { Mod: "Ctrl", Shift: "Shift", Alt: "Alt" };
  const formatted = keys.map((key) => modifiers[key] ?? key);
  return mac ? formatted.join("") : formatted.join("+");
}

export function isModKey(e: KeyboardEvent | ReactKeyboardEvent): boolean {
  return isMacOS() ? e.metaKey : e.ctrlKey;
}
