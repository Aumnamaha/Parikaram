import { useState, useRef, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Search, X, Plus, Trash2, Check, Clock } from "lucide-react";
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

export function WorkspaceDrawer({ open, activeTab, activeTabId, onClose, onTabChange, onRefresh }: WorkspaceDrawerProps) {
  if (!open) return null;

  return (
    <div className="w-80 flex-shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex flex-col overflow-hidden" style={{ WebkitAppRegion: "no-drag" } as DragRegionStyle}>
      {/* Header with tabs */}
      <div className="flex items-center gap-1 px-2 py-2 border-b border-[var(--border-subtle)]">
        {(["history", "notes", "tasks"] as DrawerTab[]).map((tab) => (
          <button
            key={tab}
            onClick={() => onTabChange(tab)}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors capitalize ${
              activeTab === tab ? "bg-[var(--accent)]/20 text-[var(--accent)]" : "text-[var(--text-secondary)] hover:bg-white/5"
            }`}
          >
            {tab}
          </button>
        ))}
        <div className="flex-1" />
        <button onClick={onClose} className="w-6 h-6 flex items-center justify-center rounded hover:bg-white/5 transition-colors">
          <X size={14} />
        </button>
      </div>

      {/* Content */}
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

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const search = async (q: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const result = await invoke("search_history", { query: q, limit: 50 });
        setHistory(result as HistoryEntry[]);
      } catch (e) { console.error("Search failed:", e); }
      setLoading(false);
    }, 150);
  };

  const handleNavigate = async (url: string) => {
    try {
      if (activeTabId) await invoke("navigate_tab", { tabId: activeTabId, input: url });
      else await invoke("create_tab", { url, pinned: false });
      onRefresh();
    } catch (e) { console.error("History navigation failed:", e); }
  };

  const clearAll = async () => {
    await invoke("clear_history").then(loadHistory).catch(console.error);
  };

  return (
    <div className="p-3 space-y-2">
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input value={query} onChange={(e) => { setQuery(e.target.value); search(e.target.value); }}
            placeholder="Search history..."
            className="w-full pl-7 pr-2 py-1.5 text-xs bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-md outline-none focus:border-[var(--accent)]" />
        </div>
        <button onClick={clearAll} className="px-2 py-1.5 text-[10px] bg-red-500/10 text-red-400 rounded-md hover:bg-red-500/20 transition-colors">Clear</button>
      </div>

      {loading && <div className="text-xs text-[var(--text-secondary)] py-4 text-center">Searching...</div>}

      {!loading && history.map((h) => (
        <button key={h.id} onClick={() => handleNavigate(h.url)}
          className="w-full flex items-start gap-2 p-2 rounded-lg hover:bg-white/5 transition-colors text-left">
          <div className="flex-shrink-0 w-6 h-6 rounded bg-[var(--accent)]/10 flex items-center justify-center mt-0.5">
            <Clock size={12} className="text-[var(--accent)]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium truncate">{h.title}</div>
            <div className="text-[10px] text-[var(--text-secondary)] truncate">{h.url}</div>
          </div>
          <span className="flex-shrink-0 text-[9px] bg-white/5 px-1.5 py-0.5 rounded-full mt-0.5">{h.visit_count}v</span>
        </button>
      ))}

      {!loading && history.length === 0 && (
        <div className="text-xs text-[var(--text-secondary)] py-8 text-center">No history yet</div>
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

  useEffect(() => { loadNotes(); }, [loadNotes]);

  const selectNote = (note: NoteEntry) => { setSelectedId(note.id); setTitle(note.title); setContent(note.content); };

  const createNote = async () => {
    try {
      const result = await invoke("upsert_note", { id: null, title: "Untitled", content: "" });
      const list = result as NoteEntry[];
      setNotes(list);
      const created = list[0];
      if (created) selectNote(created);
    } catch (e) { console.error("Create note failed:", e); }
  };

  const saveNote = async () => {
    if (!selectedId || !title.trim()) return;
    await invoke("upsert_note", { id: selectedId, title, content }).then(loadNotes).catch(console.error);
  };

  const deleteNote = async (id: string) => {
    await invoke("delete_note", { id }).then(() => { setNotes((prev) => prev.filter((n) => n.id !== id)); if (selectedId === id) setSelectedId(null); }).catch(console.error);
  };

  return (
    <div className="p-3 space-y-2">
      <button onClick={createNote} className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs bg-[var(--accent)]/10 text-[var(--accent)] rounded-md hover:bg-[var(--accent)]/20 transition-colors border border-[var(--accent)]/20">
        <Plus size={12} /> New Note
      </button>

      {notes.map((n) => (
        <div key={n.id} className={`flex items-center justify-between gap-1 rounded-md px-2 py-1.5 text-xs transition-colors ${selectedId === n.id ? "bg-[var(--accent)]/10" : "hover:bg-white/5"}`}>
          <button onClick={() => selectNote(n)} aria-pressed={selectedId === n.id} className="min-w-0 flex-1 truncate text-left">
            {n.title || "Untitled"}
          </button>
          <button onClick={() => deleteNote(n.id)} aria-label={`Delete note ${n.title || "Untitled"}`} className="flex h-4 w-4 flex-shrink-0 items-center justify-center opacity-40 hover:opacity-100 focus:opacity-100">
            <X size={12} />
          </button>
        </div>
      ))}

      {selectedId && (
        <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Note title..."
            className="w-full px-2 py-1.5 text-xs bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-md outline-none focus:border-[var(--accent)]" />
          <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={8} placeholder="Write your note..."
            className="w-full px-2 py-1.5 text-xs bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-md outline-none focus:border-[var(--accent)] resize-none" />
          <button onClick={saveNote} className="w-full px-2 py-1.5 text-xs bg-[var(--accent)]/20 text-[var(--accent)] rounded-md hover:bg-[var(--accent)]/30 transition-colors">Save Note</button>
        </div>
      )}

      {notes.length === 0 && !selectedId && (
        <div className="text-xs text-[var(--text-secondary)] py-8 text-center">No notes yet. Create one above.</div>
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

  useEffect(() => { loadTasks(); }, [loadTasks]);

  const addTask = async () => {
    if (!newTitle.trim()) return;
    await invoke("upsert_task", { id: null, title: newTitle.trim(), dueLabel: dueLabel || undefined })
      .then(loadTasks).catch(console.error);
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
    <div className="p-3 space-y-2">
      <div className="space-y-1.5">
        <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Add a task..."
          onKeyDown={(e) => { if (e.key === "Enter") addTask(); }}
          className="w-full px-2 py-1.5 text-xs bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-md outline-none focus:border-[var(--accent)]" />
        <div className="flex gap-1">
          <input value={dueLabel} onChange={(e) => setDueLabel(e.target.value)} placeholder="Due label..."
            onKeyDown={(e) => { if (e.key === "Enter") addTask(); }}
            className="flex-1 px-2 py-1 text-[10px] bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-md outline-none focus:border-[var(--accent)]" />
          <button onClick={addTask} className="px-2 py-1.5 text-xs bg-[var(--accent)]/20 text-[var(--accent)] rounded-md hover:bg-[var(--accent)]/30 transition-colors">Add</button>
        </div>
      </div>

      {tasks.map((t) => (
        <div key={t.id} className={`flex items-center gap-2 p-2 rounded-lg transition-colors ${t.completed ? "opacity-50" : ""}`}>
          <button onClick={() => toggleTask(t.id)} aria-pressed={t.completed} aria-label={t.completed ? `Mark ${t.title} incomplete` : `Mark ${t.title} complete`} className={`w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition-colors ${t.completed ? "bg-[var(--accent)] border-[var(--accent)]" : "border-[var(--text-secondary)] hover:border-[var(--accent)]"}`}>
            {t.completed && <Check size={10} className="text-white" />}
          </button>
          <div className="min-w-0 flex-1">
            <span className={`text-xs ${t.completed ? "line-through" : ""}`}>{t.title}</span>
            {t.due_label && <span className="text-[9px] text-[var(--text-secondary)] ml-1">{t.due_label}</span>}
          </div>
          <button onClick={() => deleteTask(t.id)} aria-label={`Delete task ${t.title}`} className="flex h-4 w-4 flex-shrink-0 items-center justify-center opacity-40 hover:opacity-100 focus:opacity-100">
            <Trash2 size={12} />
          </button>
        </div>
      ))}

      {tasks.length === 0 && (
        <div className="text-xs text-[var(--text-secondary)] py-8 text-center">No tasks yet. Add one above.</div>
      )}
    </div>
  );
}
