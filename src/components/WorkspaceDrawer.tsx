import { useState, useRef, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Search, X, Plus, Trash2, Check, Clock, CheckCircle2, StickyNote } from "lucide-react";
import type { HistoryEntry, NoteEntry, TaskEntry, DrawerTab } from "../types/store";
import type { DragRegionStyle } from "../types/style";

interface WorkspaceDrawerProps {
  open: boolean;
  activeTab: DrawerTab;
  activeTabId?: string | null;
  onClose: () => void;
  onTabChange: (tab: DrawerTab) => void;
  onRefresh: () => void;
}

const TABS: { id: DrawerTab; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: "history", label: "History", icon: Clock },
  { id: "notes", label: "Notes", icon: StickyNote },
  { id: "tasks", label: "Tasks", icon: CheckCircle2 },
];

export function WorkspaceDrawer({ open, activeTab, activeTabId, onClose, onTabChange, onRefresh }: WorkspaceDrawerProps) {
  if (!open) return null;

  return (
    <div
      className="animate-fade flex w-[320px] flex-shrink-0 flex-col overflow-hidden border-l border-[var(--stroke)] bg-[var(--glass-strong)] backdrop-blur-2xl"
      style={{ WebkitAppRegion: "no-drag" } as DragRegionStyle}
    >
      <div className="flex items-center justify-between gap-1 border-b border-[var(--stroke-soft)] px-2.5 py-2">
        <div className="flex items-center gap-0.5" role="tablist" aria-label="Workspace panels">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={selected}
                onClick={() => onTabChange(tab.id)}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] transition-colors duration-200 ${
                  selected
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--glass-quiet)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon size={12} />
                {tab.label}
              </button>
            );
          })}
        </div>
        <button onClick={onClose} aria-label="Close workspace drawer" title="Close" className="icon-btn h-6 min-w-6">
          <X size={13} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {activeTab === "history" && <HistoryPanel activeTabId={activeTabId} onRefresh={onRefresh} />}
        {activeTab === "notes" && <NotesPanel />}
        {activeTab === "tasks" && <TasksPanel />}
      </div>
    </div>
  );
}

/* ---- History Panel ---- */
function HistoryPanel({ activeTabId, onRefresh }: { activeTabId?: string | null; onRefresh: () => void }) {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadHistory = useCallback(() => {
    invoke("search_history", { query: "", limit: 50 })
      .then((result) => setHistory(result as HistoryEntry[]))
      .catch((e) => console.error("Failed to load history:", e));
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
  }, []);

  const search = async (q: string) => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const result = await invoke("search_history", { query: q, limit: 50 });
        setHistory(result as HistoryEntry[]);
      } catch (e) {
        console.error("Search failed:", e);
      }
      setLoading(false);
    }, 150);
  };

  const handleNavigate = async (url: string) => {
    try {
      if (activeTabId) await invoke("navigate_tab", { tabId: activeTabId, input: url });
      else await invoke("create_tab", { url, pinned: false });
      onRefresh();
    } catch (e) {
      console.error("History navigation failed:", e);
    }
  };

  const clearAll = async () => {
    await invoke("clear_history").then(loadHistory).catch(console.error);
  };

  return (
    <div className="space-y-2 p-3">
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              search(e.target.value);
            }}
            placeholder="Search history…"
            aria-label="Search history"
            className="field mono py-1.5 pl-7 text-[11px]"
          />
        </div>
        <button
          onClick={clearAll}
          className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-2 py-1.5 text-[10px] text-rose-300 transition-colors hover:bg-rose-500/20"
        >
          Clear
        </button>
      </div>

      {loading && <div className="py-4 text-center text-[11px] text-[var(--text-muted)]">Searching…</div>}

      {!loading &&
        history.map((h) => (
          <button
            key={h.id}
            onClick={() => handleNavigate(h.url)}
            className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors duration-200 hover:bg-[var(--glass-quiet)]"
          >
            <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md bg-[var(--accent-soft)]">
              <Clock size={10} className="text-[var(--accent)]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11.5px] text-[var(--text-primary)]">{h.title || h.url}</span>
              <span className="mono block truncate text-[9px] text-[var(--text-muted)]">{h.url}</span>
            </span>
            <span className="mono mt-0.5 flex-shrink-0 rounded-full bg-[var(--glass-quiet)] px-1.5 py-0.5 text-[8.5px] text-[var(--text-muted)]">
              {h.visit_count}v
            </span>
          </button>
        ))}

      {!loading && history.length === 0 && (
        <div className="py-8 text-center text-[11px] text-[var(--text-muted)]">No history yet</div>
      )}
    </div>
  );
}

/* ---- Notes Panel ---- */
function NotesPanel() {
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");

  const loadNotes = useCallback(() => {
    invoke("list_notes")
      .then((result) => setNotes(result as NoteEntry[]))
      .catch(console.error);
  }, []);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  const selectNote = (note: NoteEntry) => {
    setSelectedId(note.id);
    setTitle(note.title);
    setContent(note.content);
  };

  const createNote = async () => {
    try {
      const result = await invoke("upsert_note", { id: null, title: "Untitled", content: "" });
      const list = result as NoteEntry[];
      setNotes(list);
      const created = list[0];
      if (created) selectNote(created);
    } catch (e) {
      console.error("Create note failed:", e);
    }
  };

  const saveNote = async () => {
    if (!selectedId || !title.trim()) return;
    await invoke("upsert_note", { id: selectedId, title, content }).then(loadNotes).catch(console.error);
  };

  const deleteNote = async (id: string) => {
    await invoke("delete_note", { id })
      .then(() => {
        setNotes((prev) => prev.filter((n) => n.id !== id));
        if (selectedId === id) setSelectedId(null);
      })
      .catch(console.error);
  };

  return (
    <div className="space-y-2 p-3">
      <button
        onClick={createNote}
        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--accent)_28%,transparent)] bg-[var(--accent-soft)] px-2 py-1.5 text-[11px] text-[var(--accent)] transition-colors hover:brightness-125"
      >
        <Plus size={12} /> New note
      </button>

      {notes.map((n) => (
        <div
          key={n.id}
          className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-[11.5px] transition-colors ${
            selectedId === n.id ? "bg-[var(--accent-soft)] text-[var(--text-primary)]" : "text-[var(--text-secondary)] hover:bg-[var(--glass-quiet)]"
          }`}
        >
          <button
            onClick={() => selectNote(n)}
            aria-pressed={selectedId === n.id}
            className="min-w-0 flex-1 truncate text-left"
          >
            {n.title || "Untitled"}
          </button>
          <button
            onClick={() => deleteNote(n.id)}
            aria-label={`Delete note ${n.title || "Untitled"}`}
            className="flex h-4 w-4 flex-shrink-0 items-center justify-center opacity-40 hover:opacity-100 focus:opacity-100"
          >
            <X size={11} />
          </button>
        </div>
      ))}

      {selectedId && (
        <div className="space-y-2 border-t border-[var(--stroke-soft)] pt-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Note title…"
            aria-label="Note title"
            className="field text-[11.5px]"
          />
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={8}
            placeholder="Write your note…"
            aria-label="Note content"
            className="field resize-none text-[11.5px]"
          />
          <button onClick={saveNote} className="btn-accent w-full !text-[11px]">
            Save note
          </button>
        </div>
      )}

      {notes.length === 0 && !selectedId && (
        <div className="py-8 text-center text-[11px] text-[var(--text-muted)]">No notes yet. Create one above.</div>
      )}
    </div>
  );
}

/* ---- Tasks Panel ---- */
function TasksPanel() {
  const [tasks, setTasks] = useState<TaskEntry[]>([]);
  const [newTitle, setNewTitle] = useState("");
  const [dueLabel, setDueLabel] = useState("");

  const loadTasks = useCallback(() => {
    invoke("list_tasks")
      .then((result) => setTasks(result as TaskEntry[]))
      .catch(console.error);
  }, []);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const addTask = async () => {
    if (!newTitle.trim()) return;
    await invoke("upsert_task", { id: null, title: newTitle.trim(), dueLabel: dueLabel || undefined })
      .then(loadTasks)
      .catch(console.error);
    setNewTitle("");
    setDueLabel("");
  };

  const toggleTask = async (id: string) => {
    await invoke("toggle_task", { id }).then(loadTasks).catch(console.error);
  };

  const deleteTask = async (id: string) => {
    await invoke("delete_task", { id }).then(loadTasks).catch(console.error);
  };

  return (
    <div className="space-y-2 p-3">
      <div className="space-y-1.5">
        <input
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Add a task…"
          aria-label="New task"
          onKeyDown={(e) => {
            if (e.key === "Enter") void addTask();
          }}
          className="field text-[11.5px]"
        />
        <div className="flex gap-1">
          <input
            value={dueLabel}
            onChange={(e) => setDueLabel(e.target.value)}
            placeholder="Due label…"
            aria-label="Due label"
            onKeyDown={(e) => {
              if (e.key === "Enter") void addTask();
            }}
            className="field mono flex-1 py-1 text-[10px]"
          />
          <button onClick={addTask} className="btn-accent px-3 !text-[11px]">
            Add
          </button>
        </div>
      </div>

      {tasks.map((t) => (
        <div
          key={t.id}
          className={`flex items-center gap-2 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-[var(--glass-quiet)] ${
            t.completed ? "opacity-50" : ""
          }`}
        >
          <button
            onClick={() => toggleTask(t.id)}
            aria-pressed={t.completed}
            aria-label={t.completed ? `Mark ${t.title} incomplete` : `Mark ${t.title} complete`}
            className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
              t.completed
                ? "border-[var(--accent)] bg-[var(--accent)]"
                : "border-[var(--stroke-strong)] hover:border-[var(--accent)]"
            }`}
          >
            {t.completed && <Check size={9} className="text-[#0b0c14]" />}
          </button>
          <div className="min-w-0 flex-1">
            <span className={`text-[11.5px] text-[var(--text-primary)] ${t.completed ? "line-through" : ""}`}>
              {t.title}
            </span>
            {t.due_label && (
              <span className="mono ml-1.5 text-[9px] text-[var(--text-muted)]">{t.due_label}</span>
            )}
          </div>
          <button
            onClick={() => deleteTask(t.id)}
            aria-label={`Delete task ${t.title}`}
            className="flex h-4 w-4 flex-shrink-0 items-center justify-center opacity-40 hover:opacity-100 focus:opacity-100"
          >
            <Trash2 size={11} />
          </button>
        </div>
      ))}

      {tasks.length === 0 && (
        <div className="py-8 text-center text-[11px] text-[var(--text-muted)]">No tasks yet. Add one above.</div>
      )}
    </div>
  );
}
