import { useState, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ShortcutBadge } from "./ShortcutBadge";
import type { BrowserSnapshot } from "../types/browser";
import type { AiProviderInfo, UiChatMessage, QuickAction } from "../types/ai";
import { Sparkles, X, Send, Key, Trash2, Copy, ChevronDown, ChevronUp, Bot, Settings, Cpu, RefreshCw, LoaderCircle } from "lucide-react";
import type { DragRegionStyle } from "../types/style";
import { listenAiStream } from "../lib/ai-stream";
import { HAS_TAURI } from "../lib/tauri";

interface AiSidebarProps {
  snap: BrowserSnapshot | null;
  onClose: () => void;
  /** Tab-list refresh hook so "Sign up with Google" can open a new Parikaram tab. */
  onRefresh?: () => void;
}

/** Message/stream ids are generated outside the component so render stays pure. */
let idSequence = 0;
function createId(prefix: string): string {
  idSequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSequence}`;
}

const QUICK_ACTIONS: QuickAction[] = [
  { label: "Summarize Page", prompt: "Summarize the key points of this page." },
  { label: "Key Takeaways", prompt: "Extract the key takeaways from this page." },
  { label: "Pros & Cons", prompt: "Compare the pros and cons discussed on this page." },
  { label: "Explain Concepts", prompt: "Explain the technical concepts on this page in simple terms." },
];

/** Gemini tab configuration & localStorage persistence keys. */
const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.5-pro"];
const GEMINI_API_KEY_URL = "https://aistudio.google.com/apikey";
const PANEL_TAB_KEY = "parikaram.neural.panel";
const GEMINI_MODEL_KEY = "parikaram.neural.gemini.model";
const GEMINI_PROFILE_KEY = "parikaram.neural.gemini.profile";
const GEMINI_LOCAL_KEY_KEY = "parikaram.neural.gemini.key";

function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    console.error(`Failed to read preference ${key}:`, error);
    return null;
  }
}

function writePreference(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.error(`Failed to save preference ${key}:`, error);
  }
}

/**
 * Mirror of the Rust `normalize_openai_base_url`: trim whitespace and trailing
 * slashes, then append `/v1` when the URL has no path component so that
 *  `http://host:port` overrides still hit `/v1/models` and `/v1/chat/completions`.
 */
function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return trimmed;
  const schemeIdx = trimmed.indexOf("://");
  if (schemeIdx === -1) return trimmed;
  const afterScheme = trimmed.slice(schemeIdx + 3);
  return afterScheme.includes("/") ? trimmed : `${trimmed}/v1`;
}

function renderMarkdown(text: string): React.ReactNode[] {
  const lines = text.split("\n");
  const elements: React.ReactNode[] = [];
  let inCodeBlock = false;
  let codeContent = "";
  let idx = 0;

  for (const line of lines) {
    if (line.trimStart().startsWith("```")) {
      if (inCodeBlock) {
        elements.push(
          <div key={idx++} className="relative my-2">
            <pre className="overflow-x-auto rounded-lg border border-[var(--stroke-soft)] bg-[var(--glass-quiet)] p-3 font-mono text-[11.5px]">
              <code>{codeContent}</code>
            </pre>
            <button
              onClick={() => navigator.clipboard.writeText(codeContent)}
              aria-label="Copy code"
              className="absolute right-2 top-2 rounded border border-[var(--stroke-soft)] bg-[var(--glass-strong)] px-1.5 py-0.5 text-[10px] transition-colors hover:bg-[var(--glass-hover)]"
            >
              <Copy size={11} />
            </button>
          </div>,
        );
        inCodeBlock = false;
        codeContent = "";
      } else {
        inCodeBlock = true;
      }
    } else if (inCodeBlock) {
      codeContent += (codeContent ? "\n" : "") + line;
    } else {
      elements.push(
        <div key={idx++} className="leading-relaxed">
          {line || "\u00A0"}
        </div>,
      );
    }
  }

  if (inCodeBlock) {
    elements.push(
      <pre key={idx} className="overflow-x-auto rounded-lg border border-[var(--stroke-soft)] bg-[var(--glass-quiet)] p-3 font-mono text-[11.5px]">
        <code>{codeContent}</code>
      </pre>,
    );
  }

  return elements;
}

export function AiSidebar({ snap, onClose, onRefresh }: AiSidebarProps) {
  const [providers, setProviders] = useState<AiProviderInfo[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState("lmstudio");
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [baseUrlOverride, setBaseUrlOverride] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKeyDrawer, setShowKeyDrawer] = useState(false);
  const [attachContext, setAttachContext] = useState(false);
  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingRequestId, setStreamingRequestId] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const streamUnlistenRef = useRef<(() => void) | null>(null);

  // Neural panel tab: local OpenAI-compatible provider vs Gemini cloud.
  const [panelTab, setPanelTab] = useState<"local" | "gemini">(() =>
    readPreference(PANEL_TAB_KEY) === "gemini" ? "gemini" : "local",
  );
  const [geminiModel, setGeminiModel] = useState<string>(
    () => readPreference(GEMINI_MODEL_KEY) || "gemini-2.5-flash",
  );
  const [geminiProfile, setGeminiProfile] = useState<string | null>(() =>
    readPreference(GEMINI_PROFILE_KEY),
  );
  const [showGeminiAuthForm, setShowGeminiAuthForm] = useState(false);
  const [geminiEmailInput, setGeminiEmailInput] = useState("");
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  // Outside Tauri (plain Vite design review) the OS keychain is unavailable,
  // so the Gemini key falls back to localStorage purely for UI state.
  const [geminiLocalFallback, setGeminiLocalFallback] = useState(
    () => !HAS_TAURI && !!readPreference(GEMINI_LOCAL_KEY_KEY),
  );
  // Live model catalogue imported from the Gemini v1beta/models API.
  const [geminiModels, setGeminiModels] = useState<string[]>([]);
  const [geminiModelsBusy, setGeminiModelsBusy] = useState(false);
  const [geminiModelsError, setGeminiModelsError] = useState<string | null>(null);

  // Persist the selected tab and Gemini model across sessions.
  useEffect(() => {
    writePreference(PANEL_TAB_KEY, panelTab);
  }, [panelTab]);
  useEffect(() => {
    writePreference(GEMINI_MODEL_KEY, geminiModel);
  }, [geminiModel]);

  // Load providers on mount.
  useEffect(() => {
    invoke("list_ai_providers")
      .then((r) => {
        const data = r as AiProviderInfo[];
        setProviders(data);
        const def = data.find((p) => p.id === "lmstudio") || data[0];
        if (def) {
          setSelectedProviderId(def.id);
          setSelectedModel(def.default_model);
        }
      })
      .catch(console.error);
  }, []);

  // Load models for the selected provider. Debounced (~400ms) so typing a
  // Base URL override does not fire a request per keystroke; whenever the
  // Weight selection is blank or the "local-model" placeholder, the first
  // loaded model (e.g. qwen4-35b-a3b) is auto-selected.
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const normalizedOverride = normalizeBaseUrl(baseUrlOverride);
        const r = await invoke<string[]>("list_provider_models", {
          providerId: selectedProviderId,
          baseUrlOverride: normalizedOverride || null,
        });
        if (cancelled) return;
        const list = r as string[];
        setModels(list);
        // Select the first available model when the current model is unavailable.
        if (list.length > 0) setSelectedModel((prev) => (list.includes(prev) ? prev : list[0]));
      } catch {
        if (cancelled) return;
        const prov = providers.find((p) => p.id === selectedProviderId);
        setModels(prov ? [prov.default_model] : []);
      }
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selectedProviderId, baseUrlOverride, providers]);

  // The command palette can hand the current page to the assistant.
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ url: string; title: string }>).detail;
      setAttachContext(true);
      setInputText(`Summarize this page: ${detail?.title ?? "current page"}`);
      inputRef.current?.focus();
    };
    window.addEventListener("parikaram-ai-ask-page", handler);
    return () => window.removeEventListener("parikaram-ai-ask-page", handler);
  }, []);

  // Drop the stream listener if the sidebar closes mid-stream.
  useEffect(
    () => () => {
      streamUnlistenRef.current?.();
      streamUnlistenRef.current = null;
    },
    [],
  );

  // Follow the transcript as tokens arrive.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const currentProvider = providers.find((p) => p.id === selectedProviderId) || providers[0];
  const activeTab = snap?.active_tab_id ? snap.tabs.find((t) => t.id === snap.active_tab_id) : null;

  // Gemini sign-in state lives in the OS keychain (has_key); profile metadata
  // is persisted separately in localStorage.
  const geminiProvider = providers.find((p) => p.id === "gemini");
  const geminiSignedIn = (geminiProvider?.has_key ?? false) || geminiLocalFallback;
  const effectiveProviderId = panelTab === "gemini" ? "gemini" : selectedProviderId;
  const effectiveModel = panelTab === "gemini" ? geminiModel : selectedModel;

  const getPageContext = (): string | null => {
    if (!attachContext || !activeTab) return null;
    return `Page: ${activeTab.title}\nURL: ${activeTab.url}`;
  };

  const handleSend = async (prompt?: string) => {
    const text = (prompt ?? inputText).trim();
    if (!text || isStreaming) return;

    setInputText("");
    const userId = createId("msg-user");
    const assistantId = createId("msg-assistant");

    // Only completed turns become history; the new prompt is appended below.
    const history = messages
      .filter((m) => !m.streaming && !m.error)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [
      ...prev,
      { id: userId, role: "user", content: text },
      {
        id: assistantId,
        role: "assistant",
        content: "",
        streaming: true,
        model: effectiveModel,
      },
    ]);
    setIsStreaming(true);

    const requestId = createId("stream");
    setStreamingRequestId(requestId);

    // Subscribe before invoking so no early token is lost.
    streamUnlistenRef.current?.();
    const unlisten = await listenAiStream(requestId, {
      onChunk: (delta) => {
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + delta } : m)));
      },
      onDone: (fullText) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: fullText || m.content, streaming: false } : m)),
        );
        setIsStreaming(false);
        setStreamingRequestId("");
        streamUnlistenRef.current = null;
      },
      onError: (message) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, streaming: false, error: message, content: m.content || `Error: ${message}` }
              : m,
          ),
        );
        setIsStreaming(false);
        setStreamingRequestId("");
        streamUnlistenRef.current = null;
      },
    });
    streamUnlistenRef.current = unlisten;

    try {
      await invoke("stream_ai_chat", {
        req: {
          request_id: requestId,
          provider_id: effectiveProviderId,
          model: effectiveModel,
          base_url_override: normalizeBaseUrl(baseUrlOverride) || null,
          messages: [...history, { role: "user", content: text }],
          page_context: getPageContext(),
          temperature: 0.7,
        },
      });
    } catch (e) {
      unlisten();
      streamUnlistenRef.current = null;
      const message = String(e);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, streaming: false, error: message, content: `Error: ${message}` } : m,
        ),
      );
      setIsStreaming(false);
      setStreamingRequestId("");
    }
  };

  const handleStop = async () => {
    const requestId = streamingRequestId;
    streamUnlistenRef.current?.();
    streamUnlistenRef.current = null;
    setMessages((prev) => prev.map((m) => (m.streaming ? { ...m, streaming: false } : m)));
    setIsStreaming(false);
    setStreamingRequestId("");
    if (requestId) {
      await invoke("cancel_ai_stream", { requestId }).catch(console.error);
    }
  };

  const handleClear = () => {
    setMessages([]);
    setInputText("");
  };

  const handleSaveKey = async () => {
    if (!apiKeyInput.trim()) return;
    await invoke("set_provider_api_key", { providerId: selectedProviderId, apiKey: apiKeyInput }).catch(console.error);
    setApiKeyInput("");
    const updated = await invoke<AiProviderInfo[]>("list_ai_providers").catch(() => [] as AiProviderInfo[]);
    if (updated.length) setProviders(updated as AiProviderInfo[]);
  };

  const handleDeleteKey = async () => {
    await invoke("delete_provider_api_key", { providerId: selectedProviderId }).catch(console.error);
    const updated = await invoke<AiProviderInfo[]>("list_ai_providers").catch(() => [] as AiProviderInfo[]);
    if (updated.length) setProviders(updated as AiProviderInfo[]);
  };

  const refreshProviders = async () => {
    const updated = await invoke<AiProviderInfo[]>("list_ai_providers").catch(() => [] as AiProviderInfo[]);
    if (updated.length) setProviders(updated as AiProviderInfo[]);
  };

  // "Sign up with Google": open Google AI Studio in a new Parikaram tab and
  // reveal the inline sign-in form so the key can be pasted in-panel.
  const handleGoogleSignUp = () => {
    if (HAS_TAURI) {
      invoke("create_tab", { url: GEMINI_API_KEY_URL, pinned: false })
        .then(() => onRefresh?.())
        .catch(console.error);
    }
    setShowGeminiAuthForm(true);
  };

  const handleGeminiSignIn = async () => {
    const key = geminiKeyInput.trim();
    if (!key) return;
    let stored = false;
    if (HAS_TAURI) {
      stored = await invoke("set_provider_api_key", { providerId: "gemini", apiKey: key })
        .then(() => true)
        .catch(() => false);
    }
    if (!stored) {
      localStorage.setItem(GEMINI_LOCAL_KEY_KEY, key);
      setGeminiLocalFallback(true);
    }
    const profile = geminiEmailInput.trim() || "Google Account";
    setGeminiProfile(profile);
    localStorage.setItem(GEMINI_PROFILE_KEY, profile);
    setGeminiKeyInput("");
    setGeminiEmailInput("");
    setShowGeminiAuthForm(false);
    await refreshProviders();
    // A fresh key means a fresh catalogue: pull the models it can access.
    void importGeminiModels();
  };

  /**
   * Imports every Gemini model the saved (or given) API key can call via the
   * native v1beta/models endpoint, replacing the static fallback list.
   */
  const importGeminiModels = async () => {
    if (!HAS_TAURI || geminiModelsBusy) return;
    setGeminiModelsBusy(true);
    setGeminiModelsError(null);
    try {
      const list = await invoke<{ id: string }[]>("list_gemini_models", { apiKey: null });
      const ids = list.map((m) => m.id).filter((id) => typeof id === "string" && id.length > 0);
      if (ids.length === 0) {
        setGeminiModelsError("No chat-capable models found for this API key.");
      } else {
        setGeminiModels(ids);
        setGeminiModel((prev) => (ids.includes(prev) ? prev : ids[0]));
      }
    } catch (error) {
      setGeminiModelsError(typeof error === "string" ? error : error instanceof Error ? error.message : "Model import failed.");
    } finally {
      setGeminiModelsBusy(false);
    }
  };

  // Auto-import the catalogue whenever a Gemini session exists (mount or
  // profile change) so the dropdown always reflects the signed-in key.
  useEffect(() => {
    if (geminiProfile) void importGeminiModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geminiProfile]);

  const handleGeminiSignOut = async () => {
    if (HAS_TAURI) {
      await invoke("delete_provider_api_key", { providerId: "gemini" }).catch(console.error);
    }
    localStorage.removeItem(GEMINI_LOCAL_KEY_KEY);
    localStorage.removeItem(GEMINI_PROFILE_KEY);
    setGeminiProfile(null);
    setGeminiLocalFallback(false);
    setShowGeminiAuthForm(false);
    await refreshProviders();
  };

  // Enter sends, Shift+Enter inserts a newline.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div
      className="animate-fade flex h-full w-[380px] flex-shrink-0 flex-col overflow-hidden border-l border-[var(--stroke)] bg-[var(--glass-strong)] backdrop-blur-[12px] lg:w-[404px]"
      style={{ WebkitAppRegion: "no-drag" } as DragRegionStyle}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--stroke-soft)] px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-6 w-6 items-center justify-center rounded-lg border"
            style={{
              borderColor: "color-mix(in srgb, var(--accent) 40%, transparent)",
              background: "var(--accent-soft)",
            }}
          >
            <Sparkles size={13} style={{ color: "var(--accent)" }} aria-hidden="true" />
          </span>
          <span className="truncate text-[12.5px] font-semibold tracking-[-0.01em]">Parikaram Neural</span>
          <ShortcutBadge keys={["Mod", "E"]} className="ml-0.5 hidden sm:inline-flex" />
        </div>
        <div className="flex items-center gap-0.5">
          <button onClick={handleClear} aria-label="Clear conversation" title="Clear conversation" className="icon-btn h-7 min-w-7">
            <Trash2 size={13} />
          </button>
          <button onClick={onClose} aria-label="Close copilot" title="Close (Esc)" className="icon-btn h-7 min-w-7">
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Provider tab switcher: local OpenAI-compatible models vs Gemini */}
      <div className="border-b border-[var(--stroke-soft)] px-3.5 py-2">
        <div
          role="tablist"
          aria-label="Neural provider"
          className="grid grid-cols-2 gap-1 rounded-[10px] border border-[#262837] bg-[#13141c] p-1"
        >
          <button
            role="tab"
            aria-selected={panelTab === "local"}
            onClick={() => setPanelTab("local")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
              panelTab === "local"
                ? "border border-[#5b63d3]/50 bg-[#222536] text-white shadow-sm"
                : "border border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Cpu size={12} aria-hidden="true" />
            Local Model
          </button>
          <button
            role="tab"
            aria-selected={panelTab === "gemini"}
            onClick={() => setPanelTab("gemini")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
              panelTab === "gemini"
                ? "border border-[#5b63d3]/50 bg-[#222536] text-white shadow-sm"
                : "border border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Sparkles size={12} aria-hidden="true" />
            Gemini
            {!geminiSignedIn && (
              <span className="rounded-full border border-[#5b63d3]/30 bg-[#5b63d3]/20 px-1.5 py-0.5 text-[10px] leading-none text-[#a5abff]">
                Sign up
              </span>
            )}
          </button>
        </div>
      </div>

      {panelTab === "local" && (
      <div className="space-y-2 border-b border-[var(--stroke-soft)] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <label htmlFor="ai-provider" className="w-14 shrink-0 text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
            Model
          </label>
          <select
            id="ai-provider"
            value={selectedProviderId}
            onChange={(e) => {
              setSelectedProviderId(e.target.value);
              setSelectedModel("");
            }}
            className="field mono flex-1 cursor-pointer py-1 text-[11px]"
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.requires_key && !p.has_key ? " 🔑" : ""}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="ai-model" className="w-14 shrink-0 text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
            Weight
          </label>
          <select
            id="ai-model"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="field mono flex-1 cursor-pointer py-1 text-[11px]"
          >
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <button
          onClick={() => setShowKeyDrawer(!showKeyDrawer)}
          aria-expanded={showKeyDrawer}
          className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
        >
          {showKeyDrawer ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
          <Settings size={11} />
          Connection & API key
        </button>

        {showKeyDrawer && (
          <div className="animate-fade space-y-2 pt-1">
            <label htmlFor="ai-base-url" className="text-[10px] text-[var(--text-muted)]">
              Base URL override
            </label>
            <input
              id="ai-base-url"
              type="text"
              value={baseUrlOverride}
              onChange={(e) => setBaseUrlOverride(e.target.value)}
              placeholder={
                currentProvider?.base_url
                  ? `Default: ${normalizeBaseUrl(currentProvider.base_url)} (/v1 auto-appended if omitted)`
                  : "http://127.0.0.1:1234/v1"
              }
              className="field mono text-[11px]"
            />

            {currentProvider?.requires_key && (
              <div>
                {!currentProvider.has_key ? (
                  <>
                    <label htmlFor="ai-api-key" className="text-[10px] text-[var(--text-muted)]">
                      API key
                    </label>
                    <input
                      id="ai-api-key"
                      type="password"
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      placeholder="Enter API key…"
                      className="field mono text-[11px]"
                    />
                    <button onClick={handleSaveKey} className="btn-accent mt-1.5 w-full !text-[11px]">
                      Save to OS keychain
                    </button>
                  </>
                ) : (
                  <div className="glass-soft flex items-center gap-2 px-2.5 py-1.5">
                    <Key size={11} className="text-emerald-500" aria-hidden="true" />
                    <span className="text-[10.5px] text-emerald-500">Key stored in OS keychain</span>
                    <button onClick={handleDeleteKey} className="ml-auto text-[10px] text-rose-400 hover:text-rose-300">
                      Remove
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {panelTab === "gemini" && (
        <div className="space-y-2 border-b border-[var(--stroke-soft)] px-3.5 py-2.5">
          {geminiSignedIn ? (
            <>
              <div className="flex items-center gap-2 rounded-lg border border-[#262837] bg-[#181a24] px-2.5 py-1.5">
                <Key size={11} className="text-emerald-500" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-[10.5px] text-[var(--text-secondary)]">
                  {geminiProfile ?? "Google Account"}
                </span>
                <button
                  onClick={handleGeminiSignOut}
                  className="text-[10px] text-rose-400 transition-colors hover:text-rose-300"
                >
                  Sign out
                </button>
              </div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="ai-gemini-model"
                  className="w-14 shrink-0 text-[10px] uppercase tracking-widest text-[var(--text-muted)]"
                >
                  Model
                </label>
                <select
                  id="ai-gemini-model"
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  className="field mono flex-1 cursor-pointer py-1 text-[11px]"
                >
                  {(geminiModels.length > 0
                    ? geminiModels
                    : GEMINI_MODELS
                  ).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void importGeminiModels()}
                  disabled={geminiModelsBusy}
                  title="Import available Gemini models for the saved API key"
                  aria-label="Import available Gemini models"
                  className="shrink-0 rounded-md border border-[#262837] p-1 text-[var(--text-secondary)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  {geminiModelsBusy ? (
                    <LoaderCircle size={12} className="animate-spin" />
                  ) : (
                    <RefreshCw size={12} />
                  )}
                </button>
              </div>
              {geminiModelsError && (
                <p className="text-[9.5px] leading-relaxed text-amber-300/80">{geminiModelsError}</p>
              )}
              {geminiModels.length > 0 && !geminiModelsError && (
                <p className="text-[9px] text-[var(--text-muted)]">
                  {geminiModels.length} model{geminiModels.length === 1 ? "" : "s"} imported from your API key.
                </p>
              )}
            </>
          ) : (
            <div className="space-y-2 rounded-xl border border-[#262837] bg-[#181a24] p-3.5">
              <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Sign in to run Parikaram Neural on Gemini cloud models.
              </p>
              <button
                onClick={handleGoogleSignUp}
                className="w-full rounded-lg bg-[#5b63d3] px-2 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-[#6971e0]"
              >
                Sign up with Google
              </button>
              {showGeminiAuthForm && (
                <div className="animate-fade space-y-1.5 pt-1">
                  <label htmlFor="ai-gemini-email" className="text-[10px] text-[var(--text-muted)]">
                    Email (optional)
                  </label>
                  <input
                    id="ai-gemini-email"
                    type="text"
                    value={geminiEmailInput}
                    onChange={(e) => setGeminiEmailInput(e.target.value)}
                    placeholder="you@example.com"
                    className="field mono text-[11px]"
                  />
                  <label htmlFor="ai-gemini-key" className="text-[10px] text-[var(--text-muted)]">
                    Gemini API key
                  </label>
                  <input
                    id="ai-gemini-key"
                    type="password"
                    value={geminiKeyInput}
                    onChange={(e) => setGeminiKeyInput(e.target.value)}
                    placeholder="AIza…"
                    className="field mono text-[11px]"
                  />
                  <button
                    onClick={handleGeminiSignIn}
                    disabled={!geminiKeyInput.trim()}
                    className="btn-accent mt-1 w-full !text-[11px]"
                  >
                    Save & Sign in
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Page context pill */}
      <div className="border-b border-[var(--stroke-soft)] px-3.5 py-2">
        <button
          onClick={() => setAttachContext(!attachContext)}
          aria-pressed={attachContext}
          className={`flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] transition-all duration-200 ${
            attachContext
              ? "text-[var(--accent)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_40%,transparent)]"
              : "bg-[var(--glass-quiet)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
          style={attachContext ? { background: "var(--accent-soft)" } : undefined}
        >
          <Bot size={11} aria-hidden="true" />
          <span className="truncate">
            {attachContext && activeTab
              ? `Context: ${activeTab.title.slice(0, 34)}${activeTab.title.length > 34 ? "…" : ""}`
              : "Attach page context"}
          </span>
        </button>
      </div>

      {/* Quick actions */}
      {!isStreaming && messages.length === 0 && (
        <div className="border-b border-[var(--stroke-soft)] px-3.5 py-2.5">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {QUICK_ACTIONS.map((qa) => (
              <button
                key={qa.label}
                onClick={() => handleSend(qa.prompt)}
                className="rounded-full border border-[var(--stroke-soft)] bg-[var(--glass-quiet)] px-2.5 py-1 text-[10.5px] text-[var(--text-secondary)] transition-colors duration-200 hover:border-[var(--stroke-strong)] hover:text-[var(--text-primary)]"
              >
                {qa.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Transcript */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-3" aria-live="polite">
        {messages.length === 0 && !isStreaming && (
          <div className="mt-6 text-center">
            <span
              className="mx-auto flex h-10 w-10 items-center justify-center rounded-[13px] border"
              style={{
                borderColor: "color-mix(in srgb, var(--accent) 32%, transparent)",
                background: "var(--accent-soft)",
              }}
            >
              <Sparkles size={16} style={{ color: "var(--accent)" }} aria-hidden="true" />
            </span>
            <p className="mt-2.5 text-[12px] font-medium text-[var(--text-primary)]">Neural copilot ready</p>
            <p className="mx-auto mt-1 max-w-56 text-[10.5px] leading-relaxed text-[var(--text-muted)]">
              Attach the active page, pick a model, and ask anything about what you’re reading.
            </p>
          </div>
        )}

        {messages.map((msg) => (
          <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[88%] rounded-[13px] border px-3 py-2 text-[12px] ${
                msg.role === "user"
                  ? "border-[color-mix(in_srgb,var(--accent)_35%,transparent)] text-[var(--text-primary)]"
                  : msg.error
                    ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                    : "border-[var(--stroke-soft)] bg-[var(--glass-quiet)] text-[var(--text-primary)]"
              }`}
              style={msg.role === "user" ? { background: "var(--accent-soft)" } : undefined}
            >
              {msg.role === "assistant" && (
                <div className="mono mb-1 truncate text-[9px] text-[var(--text-muted)]">{msg.model || "default"}</div>
              )}
              {msg.role === "assistant" && !msg.error ? (
                <div className="max-w-none">{renderMarkdown(msg.content)}</div>
              ) : (
                <p className="leading-relaxed">{msg.content}</p>
              )}
              {msg.streaming && !msg.content && (
                <span
                  className="ml-1 inline-block h-3.5 w-1.5 animate-pulse rounded-full align-middle"
                  style={{ background: "var(--accent)" }}
                  aria-label="Generating"
                />
              )}
            </div>
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Composer */}
      <div className="space-y-1.5 border-t border-[var(--stroke-soft)] px-3.5 py-2.5">
        {isStreaming && (
          <button
            onClick={handleStop}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 py-1.5 text-[11px] text-rose-300 transition-colors hover:bg-rose-500/20"
          >
            Stop generating
          </button>
        )}
        <div className="flex items-end gap-2 rounded-[14px] border border-[var(--stroke)] bg-[var(--glass-quiet)] p-1.5 transition-colors focus-within:border-[color-mix(in_srgb,var(--accent)_55%,transparent)]">
          <textarea
            ref={inputRef}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            aria-label="Message Parikaram Neural"
            placeholder="Ask Parikaram Neural…"
            rows={1}
            className="max-h-[120px] min-h-[30px] flex-1 resize-none bg-transparent px-1.5 py-1 text-[12px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
          />
          {isStreaming ? (
            <button
              onClick={handleStop}
              aria-label="Stop streaming"
              title="Stop"
              className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-rose-500/20 text-rose-300 transition-colors hover:bg-rose-500/30"
            >
              <X size={14} />
            </button>
          ) : (
            <button
              onClick={() => handleSend()}
              disabled={!inputText.trim()}
              aria-label="Send message"
              title="Send (↵)"
              className="btn-accent h-7 w-7 flex-shrink-0 !px-0"
            >
              <Send size={13} />
            </button>
          )}
        </div>
        <p className="mono px-1 text-[9px] text-[var(--text-muted)]">
          {panelTab === "gemini"
            ? `Gemini · ${geminiModel} · cloud streaming`
            : `${currentProvider?.name ?? "Provider"} · ${selectedModel || "default"} · local streaming`}
        </p>
      </div>
    </div>
  );
}
