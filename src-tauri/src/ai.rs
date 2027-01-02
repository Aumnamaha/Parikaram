//! Multi-provider AI streaming runtime with OS keychain storage.
//!
//! Providers: LM Studio (127.0.0.1:1234/v1), Ollama, OpenAI, Anthropic, Gemini, OpenRouter.

use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri::Emitter;
use tauri::State;

// ---------------------------------------------------------------------------
// Data structs
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct AiProviderInfo {
    pub id: String,
    pub name: String,
    pub base_url: String,
    pub kind: String, // "openai" or "anthropic"
    pub requires_key: bool,
    pub has_key: bool,
    pub default_model: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ChatStreamRequest {
    pub request_id: String,
    pub provider_id: String,
    pub model: String,
    #[serde(default)]
    pub base_url_override: Option<String>,
    pub messages: Vec<ChatMessage>,
    #[serde(default)]
    pub page_context: Option<String>,
    #[serde(default = "default_temperature")]
    pub temperature: f32,
}

fn default_temperature() -> f32 {
    0.7
}

#[derive(Clone, Debug, Serialize)]
pub struct AiStreamChunkEvent {
    pub request_id: String,
    pub delta: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct AiStreamDoneEvent {
    pub request_id: String,
    pub full_text: String,
    pub provider_id: String,
    pub model: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct AiStreamErrorEvent {
    pub request_id: String,
    pub error: String,
}

// ---------------------------------------------------------------------------
// Internal state
// ---------------------------------------------------------------------------

pub struct AiInner {
    pub providers: Vec<AiProviderInfo>,
    cancellation_flags: HashMap<String, Arc<AtomicBool>>,
    pub use_memory_keyring: bool,
    memory_secrets: HashMap<String, String>,
}

impl Default for AiInner {
    fn default() -> Self {
        Self {
            providers: vec![
                AiProviderInfo {
                    id: "lmstudio".into(),
                    name: "LM Studio".into(),
                    base_url: "http://127.0.0.1:1234/v1".into(),
                    kind: "openai".into(),
                    requires_key: false,
                    has_key: false,
                    default_model: "local-model".into(),
                },
                AiProviderInfo {
                    id: "ollama".into(),
                    name: "Ollama".into(),
                    base_url: "http://127.0.0.1:11434/v1".into(),
                    kind: "openai".into(),
                    requires_key: false,
                    has_key: false,
                    default_model: "llama3".into(),
                },
                AiProviderInfo {
                    id: "openai".into(),
                    name: "OpenAI".into(),
                    base_url: "https://api.openai.com/v1".into(),
                    kind: "openai".into(),
                    requires_key: true,
                    has_key: false,
                    default_model: "gpt-4o".into(),
                },
                AiProviderInfo {
                    id: "anthropic".into(),
                    name: "Anthropic".into(),
                    base_url: "https://api.anthropic.com/v1".into(),
                    kind: "anthropic".into(),
                    requires_key: true,
                    has_key: false,
                    default_model: "claude-sonnet-4-20250514".into(),
                },
                AiProviderInfo {
                    id: "gemini".into(),
                    name: "Google Gemini".into(),
                    base_url: "https://generativelanguage.googleapis.com/v1beta/openai".into(),
                    kind: "openai".into(),
                    requires_key: true,
                    has_key: false,
                    default_model: "gemini-2.5-flash".into(),
                },
                AiProviderInfo {
                    id: "openrouter".into(),
                    name: "OpenRouter".into(),
                    base_url: "https://openrouter.ai/api/v1".into(),
                    kind: "openai".into(),
                    requires_key: true,
                    has_key: false,
                    default_model: "anthropic/claude-sonnet-4-20250514".into(),
                },
            ],
            cancellation_flags: HashMap::new(),
            use_memory_keyring: cfg!(test),
            memory_secrets: HashMap::new(),
        }
    }
}

/// Shared state for AI provider management and streaming.
#[allow(private_interfaces)]
pub struct AiState(pub Arc<std::sync::Mutex<AiInner>>);

impl Default for AiState {
    fn default() -> Self {
        Self(Arc::new(std::sync::Mutex::new(AiInner::default())))
    }
}

/// Owns the cancellation registration until every task exit, including aborts.
struct StreamRegistration {
    state: Arc<std::sync::Mutex<AiInner>>,
    request_id: String,
    flag: Arc<AtomicBool>,
}

impl Drop for StreamRegistration {
    fn drop(&mut self) {
        match self.state.lock() {
            Ok(mut inner) => {
                if inner
                    .cancellation_flags
                    .get(&self.request_id)
                    .is_some_and(|current| Arc::ptr_eq(current, &self.flag))
                {
                    inner.cancellation_flags.remove(&self.request_id);
                }
            }
            Err(error) => {
                eprintln!("AI stream state was poisoned during cleanup: {error}");
                let mut inner = error.into_inner();
                if inner
                    .cancellation_flags
                    .get(&self.request_id)
                    .is_some_and(|current| Arc::ptr_eq(current, &self.flag))
                {
                    inner.cancellation_flags.remove(&self.request_id);
                }
            }
        }
    }
}

/// Decode complete SSE lines as UTF-8 only after the newline arrives. This keeps
/// split code points and split fields intact, and supports both LF and CRLF.
#[derive(Default)]
struct SseDecoder {
    pending: Vec<u8>,
    data: Vec<String>,
    data_bytes: usize,
}

impl SseDecoder {
    fn push(&mut self, bytes: &[u8]) -> Result<Vec<String>, String> {
        const MAX_PENDING: usize = 2 * 1024 * 1024;
        self.pending.extend_from_slice(bytes);
        if self.pending.len() > MAX_PENDING {
            return Err("SSE frame exceeds maximum size".into());
        }
        let mut events = Vec::new();
        while let Some(end) = self.pending.iter().position(|byte| *byte == b'\n') {
            let mut line: Vec<u8> = self.pending.drain(..=end).collect();
            line.pop();
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            let line = std::str::from_utf8(&line)
                .map_err(|error| format!("Invalid UTF-8 in SSE stream: {error}"))?;
            if line.is_empty() {
                if !self.data.is_empty() {
                    events.push(self.data.join("\n"));
                    self.data.clear();
                    self.data_bytes = 0;
                }
            } else if let Some(value) = line.strip_prefix("data:") {
                let value = value.strip_prefix(' ').unwrap_or(value);
                self.data_bytes += value.len() + 1;
                if self.data_bytes > MAX_PENDING {
                    return Err("SSE frame exceeds maximum size".into());
                }
                self.data.push(value.to_string());
            } else if line == "data" {
                self.data_bytes += 1;
                if self.data_bytes > MAX_PENDING {
                    return Err("SSE frame exceeds maximum size".into());
                }
                self.data.push(String::new());
            }
        }
        Ok(events)
    }
}

fn build_chat_payload(
    kind: &str,
    model: &str,
    messages: &[ChatMessage],
    temperature: f32,
) -> Result<serde_json::Value, String> {
    let mut payload = serde_json::Map::new();
    payload.insert("model".into(), serde_json::json!(model));
    payload.insert("stream".into(), serde_json::json!(true));
    payload.insert(
        "temperature".into(),
        serde_json::json!(if temperature.is_finite() {
            temperature
        } else {
            0.7
        }),
    );
    if kind == "anthropic" {
        let system: Vec<&str> = messages
            .iter()
            .filter(|m| m.role == "system")
            .map(|m| m.content.as_str())
            .collect();
        let conversation: Vec<&ChatMessage> =
            messages.iter().filter(|m| m.role != "system").collect();
        if !system.is_empty() {
            payload.insert("system".into(), serde_json::json!(system.join("\n\n")));
        }
        payload.insert(
            "messages".into(),
            serde_json::to_value(conversation).map_err(|e| e.to_string())?,
        );
        payload.insert("max_tokens".into(), serde_json::json!(4096));
    } else {
        payload.insert(
            "messages".into(),
            serde_json::to_value(messages).map_err(|e| e.to_string())?,
        );
    }
    Ok(serde_json::Value::Object(payload))
}

async fn wait_for_cancellation(cancelled: &AtomicBool) {
    while !cancelled.load(std::sync::atomic::Ordering::Relaxed) {
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
}

async fn cancellable<F: std::future::Future>(
    future: F,
    cancelled: &AtomicBool,
) -> Result<F::Output, ()> {
    use futures_util::future::{select, Either};
    if cancelled.load(std::sync::atomic::Ordering::Relaxed) {
        return Err(());
    }
    match select(Box::pin(future), Box::pin(wait_for_cancellation(cancelled))).await {
        Either::Left((output, _)) => Ok(output),
        Either::Right(((), _)) => Err(()),
    }
}

#[derive(Debug, PartialEq, Eq)]
enum StreamOutcome {
    Done(String),
    Error(String),
    Cancelled,
}

#[derive(Default)]
struct TerminalOnce(bool);
impl TerminalOnce {
    fn take(&mut self, outcome: StreamOutcome) -> Option<StreamOutcome> {
        if self.0 {
            return None;
        }
        self.0 = true;
        Some(outcome)
    }
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-testable)
// ---------------------------------------------------------------------------

/// Parse an SSE line and return the content delta, if any.
pub fn parse_sse_delta(provider_kind: &str, raw_line: &str) -> Option<String> {
    let line = raw_line.trim();
    if line.is_empty() || line.starts_with(':') || line == "data: [DONE]" {
        return None;
    }
    let json_line = if let Some(payload) = line.strip_prefix("data:") {
        payload.trim().to_string()
    } else {
        line.to_string()
    };
    if json_line.is_empty() {
        return None;
    }
    match provider_kind {
        "openai" => parse_openai_delta(&json_line),
        "anthropic" => parse_anthropic_delta(&json_line),
        _ => parse_openai_delta(&json_line),
    }
}

fn parse_openai_delta(json_line: &str) -> Option<String> {
    let value: serde_json::Value = match serde_json::from_str(json_line) {
        Ok(v) => v,
        Err(_) => return None,
    };
    if let Some(content) = value
        .get("choices")?
        .get(0)?
        .get("delta")?
        .get("content")
        .and_then(|v| v.as_str())
    {
        if !content.is_empty() {
            return Some(content.to_string());
        }
    }
    if let Some(content) = value
        .get("choices")?
        .get(0)?
        .get("message")?
        .get("content")
        .and_then(|v| v.as_str())
    {
        if !content.is_empty() {
            return Some(content.to_string());
        }
    }
    None
}

fn parse_anthropic_delta(json_line: &str) -> Option<String> {
    let value: serde_json::Value = match serde_json::from_str(json_line) {
        Ok(v) => v,
        Err(_) => return None,
    };
    if value.get("type").and_then(|v| v.as_str()) == Some("content_block_delta") {
        if let Some(text) = value.get("delta")?.get("text").and_then(|v| v.as_str()) {
            if !text.is_empty() {
                return Some(text.to_string());
            }
        }
    }
    None
}

fn is_local_host(host: &str) -> bool {
    matches!(host, "127.0.0.1" | "localhost" | "::1" | "[::1]")
}

/// Validate an optional base URL override. Prevents a compromised renderer from
/// exfiltrating stored API keys to an attacker-controlled endpoint (SSRF/key leak).
fn validate_base_url_override(
    provider: &AiProviderInfo,
    configured_base_url: &str,
    override_url: &str,
) -> Result<String, String> {
    let normalized = normalize_openai_base_url(override_url);
    if normalized.is_empty() {
        return Err("Invalid base URL override".to_string());
    }
    let parsed =
        url::Url::parse(&normalized).map_err(|_| "Invalid base URL override".to_string())?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err("Base URL override must use http or https".to_string()),
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Base URL override must not include credentials".to_string());
    }
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    let configured_host = url::Url::parse(&normalize_openai_base_url(configured_base_url))
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
        .unwrap_or_default();

    // Allow localhost (LM Studio/Ollama/local proxy) or same-host as configured provider.
    // This blocks exfiltrating API keys to arbitrary remote hosts.
    let _ = provider; // provider retained for future per-provider policy.
    if is_local_host(&host) || (!configured_host.is_empty() && host == configured_host) {
        return Ok(normalized);
    }
    Err("Base URL override host is not allowed".to_string())
}

/// Normalize an OpenAI-compatible base URL so `<base>/models` and
/// `<base>/chat/completions` always hit valid endpoints.
///
/// Trims surrounding whitespace and trailing `/`, then appends `/v1`
/// whenever the URL has no path component (e.g. `http://host:port`).
/// Existing `/v1`, `/v1beta`, or custom subpaths are preserved unchanged.
pub fn normalize_openai_base_url(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return String::new();
    }
    match trimmed.find("://") {
        Some(scheme_sep) => {
            let after_scheme = &trimmed[scheme_sep + 3..];
            if after_scheme.contains('/') {
                // Has a path component: keep /v1, /v1beta, or custom subpath.
                trimmed.to_string()
            } else {
                format!("{}/v1", trimmed)
            }
        }
        // Not an absolute URL; leave as-is.
        None => trimmed.to_string(),
    }
}

/// Built-in fallback model lists used when a provider's `/models` endpoint is
/// unreachable or answers with a non-success status. Gemini targets the 2.5
/// generation (`gemini-2.5-flash` / `gemini-2.5-pro`) used by the Neural
/// panel's Gemini tab.
pub fn provider_fallback_models(provider_id: &str) -> Vec<String> {
    match provider_id {
        "openai" => vec![
            "gpt-4o".into(),
            "gpt-4o-mini".into(),
            "gpt-3.5-turbo".into(),
        ],
        "anthropic" => vec![
            "claude-sonnet-4-20250514".into(),
            "claude-opus-4-20250514".into(),
            "claude-haiku-3-5-20250514".into(),
        ],
        "gemini" => vec!["gemini-2.5-flash".into(), "gemini-2.5-pro".into()],
        "openrouter" => vec![
            "anthropic/claude-sonnet-4-20250514".into(),
            "openai/gpt-4o".into(),
        ],
        _ => Vec::new(),
    }
}

/// Build a system prompt that includes active-tab page context.
pub fn build_system_prompt_with_context(
    page_title: Option<&str>,
    page_url: Option<&str>,
    page_snippet: Option<&str>,
) -> String {
    let mut parts = Vec::new();
    parts.push(
        "You are Parikaram AI, a helpful assistant embedded in the Parikaram browser.".to_string(),
    );
    if let Some(title) = page_title {
        parts.push(format!("Current page title: {}", title));
    }
    if let Some(url) = page_url {
        parts.push(format!("Current page URL: {}", url));
    }
    if let Some(snippet) = page_snippet {
        parts.push(format!("Page content snippet:\n```html\n{}\n```", snippet));
    }
    parts.join("\n")
}

// ---------------------------------------------------------------------------
// Keychain helpers (memory fallback for tests / headless)
// ---------------------------------------------------------------------------

impl AiInner {
    pub fn get_api_key(&self, provider_id: &str) -> Option<String> {
        if self.use_memory_keyring {
            return self.memory_secrets.get(provider_id).cloned();
        }
        if let Ok(entry) = keyring::Entry::new("app.parikaram.ai", provider_id) {
            if let Ok(key) = entry.get_password() {
                // `delete_api_key` clears entries by writing an empty password,
                // so an empty value must read back as "no key stored" — this is
                // what makes Gemini sign-out flip `has_key` back to false.
                if !key.is_empty() {
                    return Some(key);
                }
            }
        }
        None
    }

    pub fn set_api_key(&mut self, provider_id: &str, api_key: &str) -> Result<(), String> {
        if self.use_memory_keyring {
            self.memory_secrets
                .insert(provider_id.to_string(), api_key.to_string());
            return Ok(());
        }
        match keyring::Entry::new("app.parikaram.ai", provider_id) {
            Ok(entry) => entry.set_password(api_key).map_err(|e| e.to_string()),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn delete_api_key(&mut self, provider_id: &str) -> Result<(), String> {
        if self.use_memory_keyring {
            self.memory_secrets.remove(provider_id);
            return Ok(());
        }
        // Best-effort: overwrite with empty string; keyring v3 may not expose delete.
        match keyring::Entry::new("app.parikaram.ai", provider_id) {
            Ok(entry) => entry.set_password("").map_err(|e| e.to_string()),
            Err(_) => Ok(()), // silently ignore missing entries
        }
    }

    #[allow(dead_code)]
    pub fn has_provider_api_key(&self, provider_id: &str) -> bool {
        self.get_api_key(provider_id).is_some()
    }

    fn refresh_provider_info(&self, info: &AiProviderInfo) -> AiProviderInfo {
        let has_key = self.get_api_key(&info.id).is_some();
        AiProviderInfo {
            has_key,
            ..info.clone()
        }
    }

    fn find_provider(&self, provider_id: &str) -> Option<&AiProviderInfo> {
        self.providers.iter().find(|p| p.id == provider_id)
    }
}

// ---------------------------------------------------------------------------
// Tauri IPC commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn list_ai_providers(state: State<'_, AiState>) -> Result<Vec<AiProviderInfo>, String> {
    let inner = state.0.lock().map_err(|e| e.to_string())?;
    Ok(inner
        .providers
        .iter()
        .map(|p| inner.refresh_provider_info(p))
        .collect())
}

#[tauri::command]
pub async fn set_provider_api_key(
    state: State<'_, AiState>,
    provider_id: String,
    api_key: String,
) -> Result<Vec<AiProviderInfo>, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    if !inner.providers.iter().any(|p| p.id == provider_id) {
        return Err(format!("Unknown provider: {}", provider_id));
    }
    inner.set_api_key(&provider_id, &api_key)?;
    drop(inner);
    let inner = state.0.lock().map_err(|e| e.to_string())?;
    Ok(inner
        .providers
        .iter()
        .map(|p| inner.refresh_provider_info(p))
        .collect())
}

#[tauri::command]
pub async fn delete_provider_api_key(
    state: State<'_, AiState>,
    provider_id: String,
) -> Result<Vec<AiProviderInfo>, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    if !inner.providers.iter().any(|p| p.id == provider_id) {
        return Err(format!("Unknown provider: {}", provider_id));
    }
    inner.delete_api_key(&provider_id)?;
    drop(inner);
    let inner = state.0.lock().map_err(|e| e.to_string())?;
    Ok(inner
        .providers
        .iter()
        .map(|p| inner.refresh_provider_info(p))
        .collect())
}

#[tauri::command]
pub async fn list_provider_models(
    state: State<'_, AiState>,
    provider_id: String,
    base_url_override: Option<String>,
) -> Result<Vec<String>, String> {
    let (provider_info, api_root) = {
        let inner = state.0.lock().map_err(|e| e.to_string())?;
        let provider = inner
            .find_provider(&provider_id)
            .ok_or_else(|| format!("Unknown provider: {}", provider_id))?;
        let base_url = if let Some(override_url) = base_url_override.as_deref() {
            validate_base_url_override(provider, &provider.base_url, override_url)?
        } else {
            normalize_openai_base_url(&provider.base_url)
        };
        (provider.clone(), base_url)
    };

    let key: Option<String> = state
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .get_api_key(&provider_id);

    let client = reqwest::Client::new();
    let mut builder = client.get(format!("{}/models", api_root));
    if provider_info.kind == "anthropic" {
        builder = builder.header("anthropic-version", "2023-06-01");
        if let Some(ref key_val) = key {
            builder = builder.header("x-api-key", key_val.as_str());
        }
    } else if provider_info.requires_key {
        if let Some(ref key_val) = key {
            builder = builder.bearer_auth(key_val.as_str());
        }
    }

    let resp = builder.send().await.map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Ok(provider_fallback_models(&provider_id));
    }

    let body: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    Ok(body
        .get("data")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|o| o.get("id").and_then(|i| i.as_str()))
                .map(String::from)
                .collect()
        })
        .unwrap_or_default())
}

/// One entry of the native Gemini `v1beta/models` catalogue, reduced to the
/// fields the Neural panel needs to render a model picker.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GeminiModelInfo {
    pub id: String,
    pub display_name: String,
    pub description: String,
    pub input_token_limit: Option<u64>,
    pub output_token_limit: Option<u64>,
}

/// Parses one page of `GET /v1beta/models`.
///
/// Keeps only models whose `supportedGenerationMethods` contains
/// `generateContent` (chat-capable), strips the `models/` name prefix, and
/// returns the optional `nextPageToken` for pagination. Pure so it can be
/// unit-tested without network access.
pub fn parse_gemini_models_page(
    value: &serde_json::Value,
) -> (Vec<GeminiModelInfo>, Option<String>) {
    let mut models = Vec::new();
    if let Some(arr) = value.get("models").and_then(|v| v.as_array()) {
        for entry in arr {
            let supports_generate = entry
                .get("supportedGenerationMethods")
                .and_then(|v| v.as_array())
                .map(|methods| {
                    methods
                        .iter()
                        .any(|m| m.as_str() == Some("generateContent"))
                })
                .unwrap_or(false);
            if !supports_generate {
                continue;
            }
            let Some(raw_name) = entry.get("name").and_then(|v| v.as_str()) else {
                continue;
            };
            let id = raw_name
                .strip_prefix("models/")
                .unwrap_or(raw_name)
                .to_string();
            if id.is_empty() {
                continue;
            }
            models.push(GeminiModelInfo {
                display_name: entry
                    .get("displayName")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or(id.as_str())
                    .to_string(),
                description: entry
                    .get("description")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string(),
                input_token_limit: entry.get("inputTokenLimit").and_then(|v| v.as_u64()),
                output_token_limit: entry.get("outputTokenLimit").and_then(|v| v.as_u64()),
                id,
            });
        }
    }
    let next = value
        .get("nextPageToken")
        .and_then(|v| v.as_str())
        .filter(|t| !t.is_empty())
        .map(String::from);
    (models, next)
}

/// Lists every Gemini model available to an API key via the native
/// `v1beta/models` endpoint, following `nextPageToken` (bounded at 10 pages).
/// Falls back to the OS-keychain Gemini key when `api_key` is `None`/empty.
#[tauri::command]
pub async fn list_gemini_models(
    state: State<'_, AiState>,
    api_key: Option<String>,
) -> Result<Vec<GeminiModelInfo>, String> {
    let key = match api_key.filter(|k| !k.trim().is_empty()) {
        Some(explicit) => explicit.trim().to_string(),
        None => state
            .0
            .lock()
            .map_err(|e| e.to_string())?
            .get_api_key("gemini")
            .ok_or_else(|| {
                "No Gemini API key saved. Add one in the Neural panel first.".to_string()
            })?,
    };

    let client = reqwest::Client::new();
    let mut results: Vec<GeminiModelInfo> = Vec::new();
    let mut page_token: Option<String> = None;
    for _ in 0..10 {
        let mut query = vec![("key", key.as_str())];
        if let Some(token) = page_token.as_deref() {
            query.push(("pageToken", token));
        }
        let resp = client
            .get("https://generativelanguage.googleapis.com/v1beta/models")
            .query(&query)
            .send()
            .await
            .map_err(|e| format!("Gemini model list request failed: {e}"))?;
        let status = resp.status();
        if !status.is_success() {
            return Err(format!(
                "Gemini API returned HTTP {status}. Check the API key."
            ));
        }
        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Invalid Gemini models payload: {e}"))?;
        let (models, next) = parse_gemini_models_page(&body);
        results.extend(models);
        match next {
            Some(token) => page_token = Some(token),
            None => break,
        }
    }

    // De-duplicate by id while preserving API order.
    let mut seen = std::collections::HashSet::new();
    results.retain(|m| seen.insert(m.id.clone()));
    Ok(results)
}

#[tauri::command]
pub async fn stream_ai_chat(
    app: AppHandle,
    ai: State<'_, AiState>,
    _browser: State<'_, crate::browser::BrowserState>,
    req: ChatStreamRequest,
) -> Result<(), String> {
    // Validate before registering; errors here are returned directly to invoke().
    let (base_url, provider_kind, api_key) = {
        let inner = ai.0.lock().map_err(|e| e.to_string())?;
        let provider = inner
            .find_provider(&req.provider_id)
            .ok_or_else(|| format!("Unknown provider: {}", req.provider_id))?;
        let url = if let Some(ref override_url) = req.base_url_override {
            validate_base_url_override(provider, &provider.base_url, override_url)?
        } else {
            normalize_openai_base_url(&provider.base_url)
        };
        (
            url,
            provider.kind.clone(),
            inner.get_api_key(&req.provider_id),
        )
    };
    let cancelled = Arc::new(AtomicBool::new(false));
    {
        let mut inner = ai.0.lock().map_err(|e| e.to_string())?;
        if inner.cancellation_flags.contains_key(&req.request_id) {
            return Err(format!("Stream already active: {}", req.request_id));
        }
        inner
            .cancellation_flags
            .insert(req.request_id.clone(), cancelled.clone());
    }
    let registration = StreamRegistration {
        state: Arc::clone(&ai.0),
        request_id: req.request_id.clone(),
        flag: Arc::clone(&cancelled),
    };

    tauri::async_runtime::spawn(async move {
        let _registration = registration;
        let mut model = req.model.trim().to_string();
        let outcome = async {
            if req.provider_id == "lmstudio" && (model.is_empty() || model == "local-model") {
                let mut builder = reqwest::Client::new().get(format!("{base_url}/models"));
                if let Some(ref key) = api_key {
                    builder = builder.bearer_auth(key);
                }
                match cancellable(builder.send(), &cancelled).await {
                    Err(()) => return StreamOutcome::Cancelled,
                    Ok(Ok(response)) => {
                        match cancellable(response.json::<serde_json::Value>(), &cancelled).await {
                            Err(()) => return StreamOutcome::Cancelled,
                            Ok(Ok(body)) => {
                                if let Some(id) = body
                                    .get("data")
                                    .and_then(|v| v.as_array())
                                    .and_then(|arr| arr.first())
                                    .and_then(|v| v.get("id"))
                                    .and_then(|v| v.as_str())
                                    .filter(|id| !id.is_empty())
                                {
                                    model = id.to_string();
                                }
                            }
                            Ok(Err(error)) => {
                                eprintln!("LM Studio model discovery failed: {error}")
                            }
                        }
                    }
                    Ok(Err(error)) => eprintln!("LM Studio model discovery failed: {error}"),
                }
                if model.is_empty() {
                    model = "local-model".to_string();
                }
            }
            let mut messages = req.messages.clone();
            if let Some(ref context) = req.page_context {
                messages.insert(
                    0,
                    ChatMessage {
                        role: "system".into(),
                        content: format!("Page context:\n```html\n{}\n```", context),
                    },
                );
            }
            let payload =
                match build_chat_payload(&provider_kind, &model, &messages, req.temperature) {
                    Ok(payload) => payload,
                    Err(error) => return StreamOutcome::Error(error),
                };
            let endpoint = if provider_kind == "anthropic" {
                "messages"
            } else {
                "chat/completions"
            };
            let url = format!("{}/{}", base_url.trim_end_matches('/'), endpoint);
            let mut builder = reqwest::Client::new().post(url).json(&payload);
            if provider_kind == "anthropic" {
                builder = builder.header("anthropic-version", "2023-06-01");
                if let Some(ref key) = api_key {
                    builder = builder.header("x-api-key", key.as_str());
                }
            } else if let Some(ref key) = api_key {
                builder = builder.bearer_auth(key);
            }
            let response = match cancellable(builder.send(), &cancelled).await {
                Err(()) => return StreamOutcome::Cancelled,
                Ok(Err(error)) => return StreamOutcome::Error(error.to_string()),
                Ok(Ok(response)) => response,
            };
            let status = response.status();
            if !status.is_success() {
                return StreamOutcome::Error(format!("HTTP {status}"));
            }
            let mut stream = response.bytes_stream();
            let mut decoder = SseDecoder::default();
            let mut full_text = String::new();
            let mut truncated = false;
            const MAX_STREAM_TEXT_BYTES: usize = 512 * 1024;
            let mut received_end = false;
            'stream: loop {
                let next = match cancellable(stream.next(), &cancelled).await {
                    Err(()) => return StreamOutcome::Cancelled,
                    Ok(next) => next,
                };
                let bytes = match next {
                    None => break,
                    Some(Err(error)) => return StreamOutcome::Error(error.to_string()),
                    Some(Ok(bytes)) => bytes,
                };
                let events = match decoder.push(&bytes) {
                    Ok(events) => events,
                    Err(error) => return StreamOutcome::Error(error),
                };
                for event in events {
                    if event == "[DONE]" {
                        received_end = true;
                        break 'stream;
                    }
                    if let Ok(value) = serde_json::from_str::<serde_json::Value>(&event) {
                        if value.get("type").and_then(|v| v.as_str()) == Some("message_stop") {
                            received_end = true;
                            break 'stream;
                        }
                        if value.get("type").and_then(|v| v.as_str()) == Some("error") {
                            return StreamOutcome::Error(format!(
                                "Provider stream error: {}",
                                value.get("error").unwrap_or(&value)
                            ));
                        }
                    }
                    if let Some(delta) = parse_sse_delta(&provider_kind, &event) {
                        let remaining = MAX_STREAM_TEXT_BYTES.saturating_sub(full_text.len());
                        let mut end = remaining.min(delta.len());
                        while end > 0 && !delta.is_char_boundary(end) {
                            end -= 1;
                        }
                        full_text.push_str(&delta[..end]);
                        if end < delta.len() {
                            truncated = true;
                        }
                        if let Err(error) = app.emit(
                            "ai-stream-chunk",
                            AiStreamChunkEvent {
                                request_id: req.request_id.clone(),
                                delta,
                            },
                        ) {
                            return StreamOutcome::Error(format!(
                                "Failed to emit stream chunk: {error}"
                            ));
                        }
                    }
                }
            }
            if !received_end && (!decoder.pending.is_empty() || !decoder.data.is_empty()) {
                return StreamOutcome::Error("Incomplete SSE frame at end of stream".into());
            }
            if truncated {
                full_text.push_str("\n\n[response truncated]");
            }
            StreamOutcome::Done(full_text)
        }
        .await;

        // One terminal match only. Cancellation uses the existing error event
        // contract, so current clients can surface it without a protocol change.
        let mut terminal = TerminalOnce::default();
        let Some(outcome) = terminal.take(outcome) else {
            return;
        };
        let emitted = match outcome {
            StreamOutcome::Done(full_text) => app.emit(
                "ai-stream-done",
                AiStreamDoneEvent {
                    request_id: req.request_id.clone(),
                    full_text,
                    provider_id: req.provider_id.clone(),
                    model,
                },
            ),
            StreamOutcome::Error(error) => app.emit(
                "ai-stream-error",
                AiStreamErrorEvent {
                    request_id: req.request_id.clone(),
                    error,
                },
            ),
            StreamOutcome::Cancelled => app.emit(
                "ai-stream-error",
                AiStreamErrorEvent {
                    request_id: req.request_id.clone(),
                    error: "Cancelled by user".into(),
                },
            ),
        };
        if let Err(error) = emitted {
            eprintln!("Failed to emit AI stream terminal event: {error}");
        }
    });

    Ok(())
}

#[tauri::command]
pub async fn cancel_ai_stream(state: State<'_, AiState>, request_id: String) -> Result<(), String> {
    let inner = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(flag) = inner.cancellation_flags.get(&request_id) {
        flag.store(true, std::sync::atomic::Ordering::Relaxed);
    } else {
        return Err(format!("No active stream for request_id: {}", request_id));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sse_decoder_preserves_split_utf8_and_frames() {
        let bytes = "data: {\"choices\":[{\"delta\":{\"content\":\"€\"}}]}\r\n\r\n: keepalive\n\ndata: [DONE]\n\n".as_bytes();
        let euro = bytes
            .windows(3)
            .position(|part| part == "€".as_bytes())
            .expect("euro");
        let mut decoder = SseDecoder::default();
        let mut events = Vec::new();
        for part in [
            &bytes[..euro + 1],
            &bytes[euro + 1..euro + 2],
            &bytes[euro + 2..euro + 7],
            &bytes[euro + 7..],
        ] {
            events.extend(decoder.push(part).expect("valid SSE"));
        }
        assert_eq!(events.len(), 2);
        assert_eq!(parse_sse_delta("openai", &events[0]).as_deref(), Some("€"));
        assert_eq!(events[1], "[DONE]");
    }

    #[test]
    fn stream_registration_removes_its_flag_on_drop() {
        let state = Arc::new(std::sync::Mutex::new(AiInner::default()));
        let flag = Arc::new(AtomicBool::new(false));
        state
            .lock()
            .expect("lock")
            .cancellation_flags
            .insert("id".into(), flag.clone());
        {
            let _registration = StreamRegistration {
                state: state.clone(),
                request_id: "id".into(),
                flag,
            };
            assert!(state
                .lock()
                .expect("lock")
                .cancellation_flags
                .contains_key("id"));
        }
        assert!(!state
            .lock()
            .expect("lock")
            .cancellation_flags
            .contains_key("id"));
    }

    #[test]
    fn terminal_event_is_accepted_only_once() {
        let mut terminal = TerminalOnce::default();
        assert_eq!(
            terminal.take(StreamOutcome::Cancelled),
            Some(StreamOutcome::Cancelled)
        );
        assert_eq!(terminal.take(StreamOutcome::Done("incorrect".into())), None);
        assert_eq!(
            terminal.take(StreamOutcome::Error("incorrect".into())),
            None
        );
    }

    #[test]
    fn anthropic_payload_has_top_level_system_and_messages() {
        let messages = vec![
            ChatMessage {
                role: "system".into(),
                content: "rules".into(),
            },
            ChatMessage {
                role: "user".into(),
                content: "hello".into(),
            },
        ];
        let payload =
            build_chat_payload("anthropic", "claude-test", &messages, 0.7).expect("payload");
        assert_eq!(payload["system"], "rules");
        assert_eq!(payload["messages"].as_array().expect("messages").len(), 1);
        assert_eq!(payload["messages"][0]["role"], "user");
        assert_eq!(payload["max_tokens"], 4096);
        assert_eq!(payload["stream"], true);
    }

    #[test]
    fn test_default_providers_include_lmstudio_and_ollama() {
        let inner = AiInner::default();
        let ids: Vec<&str> = inner.providers.iter().map(|p| p.id.as_str()).collect();
        assert!(ids.contains(&"lmstudio"), "Must include lmstudio provider");
        assert!(ids.contains(&"ollama"), "Must include ollama provider");
        assert_eq!(ids.len(), 6, "Should have exactly 6 providers");
    }

    #[test]
    fn test_memory_keyring_set_has_delete_roundtrip() {
        let mut inner = AiInner {
            use_memory_keyring: true,
            ..Default::default()
        };
        assert!(
            inner.get_api_key("openai").is_none(),
            "Key should not exist yet"
        );

        inner.set_api_key("openai", "sk-test-key-12345").unwrap();
        assert_eq!(
            inner.get_api_key("openai"),
            Some("sk-test-key-12345".to_string())
        );

        let info = AiProviderInfo {
            id: "openai".into(),
            name: "OpenAI".into(),
            base_url: "https://api.openai.com/v1".into(),
            kind: "openai".into(),
            requires_key: true,
            has_key: false,
            default_model: "gpt-4o".into(),
        };
        let refreshed = inner.refresh_provider_info(&info);
        assert!(refreshed.has_key, "has_key should be true after setting");

        inner.delete_api_key("openai").unwrap();
        assert!(
            inner.get_api_key("openai").is_none(),
            "Key should be deleted"
        );

        inner.set_api_key("anthropic", "sk-ant-test").unwrap();
        assert_eq!(
            inner.get_api_key("anthropic"),
            Some("sk-ant-test".to_string())
        );
    }

    #[test]
    fn test_parse_openai_sse_delta_chunks_and_done() {
        let line = r#"data: {"choices":[{"delta":{"content":"Hello"}}]}"#;
        assert_eq!(parse_sse_delta("openai", line), Some("Hello".to_string()));

        let empty = r#"data: {"choices":[{"delta":{"content":""}}]}"#;
        assert_eq!(parse_sse_delta("openai", empty), None);

        assert_eq!(parse_sse_delta("openai", "data: [DONE]"), None);
        assert_eq!(parse_sse_delta("openai", ": ping"), None);
        assert_eq!(parse_sse_delta("openai", ""), None);

        let c1 =
            parse_sse_delta("openai", r#"data: {"choices":[{"delta":{"content":"A"}}]}"#).unwrap();
        let c2 =
            parse_sse_delta("openai", r#"data: {"choices":[{"delta":{"content":"B"}}]}"#).unwrap();
        assert_eq!(c1, "A");
        assert_eq!(c2, "B");

        assert_eq!(parse_sse_delta("openai", "not json at all"), None);
    }

    #[test]
    fn test_parse_anthropic_sse_content_block_delta() {
        let line = r#"data: {"type":"content_block_delta","delta":{"text":"world"}}"#;
        assert_eq!(
            parse_sse_delta("anthropic", line),
            Some("world".to_string())
        );

        let empty = r#"data: {"type":"content_block_delta","delta":{"text":""}}"#;
        assert_eq!(parse_sse_delta("anthropic", empty), None);

        let wrong_type = r#"data: {"type":"message_start"}"#;
        assert_eq!(parse_sse_delta("anthropic", wrong_type), None);

        assert_eq!(parse_sse_delta("anthropic", "garbage"), None);
    }

    #[test]
    fn test_build_system_prompt_with_page_context() {
        let prompt = build_system_prompt_with_context(
            Some("Rust Programming Language"),
            Some("https://www.rust-lang.org/learn"),
            Some("<h1>Rust</h1><p>A language for reliable software.</p>"),
        );
        assert!(prompt.contains("Parikaram AI"));
        assert!(prompt.contains("Rust Programming Language"));
        assert!(prompt.contains("rust-lang.org"));
        assert!(prompt.contains("A language for reliable software."));
    }

    #[test]
    fn test_normalize_openai_base_url() {
        // Bare host:port must gain /v1 so /models and /chat/completions resolve.
        assert_eq!(
            normalize_openai_base_url("http://172.30.224.1:1234"),
            "http://172.30.224.1:1234/v1"
        );
        // Trailing slash is trimmed, existing /v1 preserved.
        assert_eq!(
            normalize_openai_base_url("http://172.30.224.1:1234/v1/"),
            "http://172.30.224.1:1234/v1"
        );
        // Canonical OpenAI URL passes through unchanged.
        assert_eq!(
            normalize_openai_base_url("https://api.openai.com/v1"),
            "https://api.openai.com/v1"
        );
        // Whitespace and trailing slashes on a bare localhost override.
        assert_eq!(
            normalize_openai_base_url("  http://localhost:1234/  "),
            "http://localhost:1234/v1"
        );
        // Custom subpaths and /v1beta endpoints are preserved.
        assert_eq!(
            normalize_openai_base_url("https://openrouter.ai/api/v1"),
            "https://openrouter.ai/api/v1"
        );
        assert_eq!(
            normalize_openai_base_url("https://generativelanguage.googleapis.com/v1beta/openai"),
            "https://generativelanguage.googleapis.com/v1beta/openai"
        );
        // Empty input stays empty.
        assert_eq!(normalize_openai_base_url("   "), "");
    }

    #[test]
    fn test_cancel_stream_flag_lifecycle() {
        let mut inner = AiInner::default();
        let flag = Arc::new(AtomicBool::new(false));
        inner
            .cancellation_flags
            .insert("req-1".into(), flag.clone());
        assert!(
            !flag.load(std::sync::atomic::Ordering::Relaxed),
            "Should not be cancelled initially"
        );

        flag.store(true, std::sync::atomic::Ordering::Relaxed);
        assert!(
            flag.load(std::sync::atomic::Ordering::Relaxed),
            "Should be cancelled after setting"
        );

        assert!(!inner.cancellation_flags.contains_key("nonexistent"));
    }

    #[test]
    fn test_gemini_provider_defaults_to_2_5_models() {
        let inner = AiInner::default();
        let gemini = inner
            .providers
            .iter()
            .find(|p| p.id == "gemini")
            .expect("gemini provider must exist");
        assert_eq!(gemini.default_model, "gemini-2.5-flash");
        assert_eq!(
            provider_fallback_models("gemini"),
            vec!["gemini-2.5-flash".to_string(), "gemini-2.5-pro".to_string()],
            "Gemini fallback models must target the 2.5 generation"
        );
        // Unknown providers fall back to an empty list.
        assert!(provider_fallback_models("nonexistent").is_empty());
    }

    #[test]
    fn test_gemini_sign_out_clears_stored_key() {
        let mut inner = AiInner {
            use_memory_keyring: true,
            ..Default::default()
        };
        let gemini = inner
            .find_provider("gemini")
            .expect("gemini provider")
            .clone();
        inner.set_api_key("gemini", "AIza-test-key-123").unwrap();
        assert!(
            inner.refresh_provider_info(&gemini).has_key,
            "has_key should be true after saving a Gemini key"
        );
        inner.delete_api_key("gemini").unwrap();
        assert!(
            !inner.refresh_provider_info(&gemini).has_key,
            "sign-out must clear the stored Gemini key so has_key flips to false"
        );
    }

    #[test]
    fn test_parse_gemini_models_page_filters_and_strips_prefix() {
        let page = serde_json::json!({
            "models": [
                {
                    "name": "models/gemini-2.5-flash",
                    "displayName": "Gemini 2.5 Flash",
                    "description": "Fast multimodal model",
                    "inputTokenLimit": 1048576,
                    "outputTokenLimit": 65536,
                    "supportedGenerationMethods": ["generateContent", "countTokens"]
                },
                {
                    "name": "models/embedding-001",
                    "supportedGenerationMethods": ["embedContent"]
                },
                {
                    "name": "models/gemini-2.5-pro",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "supportedGenerationMethods": ["generateContent"]
                }
            ],
            "nextPageToken": "abc123"
        });
        let (models, next) = parse_gemini_models_page(&page);
        assert_eq!(next.as_deref(), Some("abc123"));
        assert_eq!(models.len(), 2, "only generateContent models survive");
        assert_eq!(models[0].id, "gemini-2.5-flash");
        assert_eq!(models[0].display_name, "Gemini 2.5 Flash");
        assert_eq!(models[0].description, "Fast multimodal model");
        assert_eq!(models[0].input_token_limit, Some(1048576));
        assert_eq!(models[0].output_token_limit, Some(65536));
        assert_eq!(models[1].id, "gemini-2.5-pro");
        // Missing displayName falls back to the stripped id.
        assert_eq!(models[1].display_name, "gemini-2.5-pro");
        assert_eq!(models[1].description, "");
        assert_eq!(models[1].input_token_limit, None);
    }

    #[test]
    fn test_parse_gemini_models_page_edge_cases() {
        // No models key at all.
        let (models, next) = parse_gemini_models_page(&serde_json::json!({}));
        assert!(models.is_empty());
        assert_eq!(next, None);

        // Empty nextPageToken is treated as "no more pages".
        let (models, next) = parse_gemini_models_page(&serde_json::json!({
            "models": [],
            "nextPageToken": ""
        }));
        assert!(models.is_empty());
        assert_eq!(next, None);

        // A model without supportedGenerationMethods is dropped.
        let (models, _) = parse_gemini_models_page(&serde_json::json!({
            "models": [{ "name": "models/gemini-legacy" }]
        }));
        assert!(models.is_empty());
    }
}
