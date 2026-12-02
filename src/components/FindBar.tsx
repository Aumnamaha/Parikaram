import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import type { FindResult } from "../types/browser";
import { HAS_TAURI } from "../lib/tauri";

interface FindBarProps {
  /** Child webview label, e.g. `tab-<id>`. */
  label: string | null;
  onClose: () => void;
}

/**
 * Floating find pill for the active child webview. Highlights live inside the
 * page as `<mark>` elements, so unmounting is what clears them.
 */
export function FindBar({ label, onClose }: FindBarProps) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<FindResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // Tied to `label` so switching tabs clears the page we were searching.
  useEffect(() => {
    if (!HAS_TAURI || !label) return;
    return () => {
      invoke("clear_find_in_page", { label }).catch(() => {});
    };
  }, [label]);

  const search = async (value: string, forward: boolean) => {
    if (!HAS_TAURI || !label) return;
    if (!value) {
      setResult(null);
      await invoke("clear_find_in_page", { label }).catch(console.error);
      return;
    }
    try {
      const next = (await invoke("find_in_page", { label, query: value, forward })) as FindResult;
      setResult(next);
    } catch (error) {
      console.error("Find in page failed:", error);
    }
  };

  const count = result?.count ?? -1;
  const index = result?.index ?? -1;
  const hasMatches = count > 0;
  const noMatches = query.length > 0 && result !== null && count === 0;

  return (
    <div className="flex shrink-0 items-center justify-center px-2 pb-1.5 pt-1">
      <div
        role="search"
        aria-label="Find in page"
        className="glass edge-light animate-rise flex w-full max-w-[460px] items-center gap-1.5 rounded-full bg-[var(--glass-strong)] px-2 py-1"
      >
        <Search size={12} className="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />

        <input
          ref={inputRef}
          data-find-input="true"
          type="text"
          spellCheck={false}
          autoComplete="off"
          aria-label="Find in page"
          placeholder="Find in page"
          value={query}
          onChange={(event) => {
            const value = event.target.value;
            setQuery(value);
            void search(value, true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              void search(query, !event.shiftKey);
              return;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              onClose();
            }
          }}
          className="mono min-w-0 flex-1 bg-transparent text-[12px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
        />

        {noMatches ? (
          <span className="shrink-0 text-[10px] text-rose-400">No matches</span>
        ) : hasMatches ? (
          <span className="mono shrink-0 tabular-nums text-[10px] text-[var(--text-muted)]">
            {index + 1}/{count}
          </span>
        ) : null}

        <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[var(--stroke-soft)]" />

        <button
          type="button"
          onClick={() => void search(query, false)}
          disabled={!hasMatches}
          aria-label="Previous match"
          title="Previous match (Shift+Enter)"
          className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
        >
          <ChevronUp size={12} />
        </button>
        <button
          type="button"
          onClick={() => void search(query, true)}
          disabled={!hasMatches}
          aria-label="Next match"
          title="Next match (Enter)"
          className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
        >
          <ChevronDown size={12} />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close find bar"
          title="Close (Esc)"
          className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
        >
          <X size={12} />
        </button>
      </div>
    </div>
  );
}
