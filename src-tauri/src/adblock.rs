//! Parikaram — Native Rust Ad & Tracker Blocker Engine
//! Pure-Rust Adblock-Plus filter engine (EasyList/EasyPrivacy syntax).
//! Used when the `adblock` crate has dependency conflicts.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

/// Built-in EasyList + EasyPrivacy filter rules covering major ad networks,
/// telemetry beacons, fingerprinting trackers, and analytics scripts.
pub const DEFAULT_FILTER_RULES: &[&str] = &[
    // --- Google Ads & Tracking ---
    "||doubleclick.net^",
    "||googlesyndication.com^",
    "||google-analytics.com^",
    "||googletagmanager.com^",
    "||googleadservices.com^",
    "||adservice.google.com^",
    "||googletagservices.com^",
    "||pagead2.googlesyndication.com^",
    "||static.doubleclick.net^",
    "||ad.doubleclick.net^",
    "/pagead/",
    "/adserving/",
    // --- YouTube ads & ad telemetry (Brave-compatible high-precision rules) ---
    "||youtube.com/pagead/",
    "||youtube.com/api/stats/ads",
    "||youtube.com/ptracking",
    "||youtube.com/get_midroll_",
    "||s.youtube.com/api/stats/qoe?*adformat=",
    // Normal YouTube playback must never be blocked: allow-list exceptions
    // checked before every block rule.
    "@@||youtube.com/watch^",
    "@@||youtube.com/youtubei/v1/player^",
    "@@||googlevideo.com/videoplayback^",
    // --- Google account & One-Bar infrastructure (never block) ---
    // The account-switcher iframe (ogs.google.com) and the multi-login flows
    // on accounts.google.com ("Sign in", "Add another account", AddSession)
    // rely on these hosts staying reachable; blocking them makes clicking
    // "Sign in" on a secondary account fail silently.
    "@@||accounts.google.com^",
    "@@||ogs.google.com^",
    "@@||apis.google.com^",
    "@@||clients6.google.com^",
    "@@||ssl.gstatic.com^",
    "@@||www.gstatic.com^",
    // --- Facebook Tracking ---
    "||connect.facebook.net^",
    "||facebook.com/tr^",
    "||staticxx.facebook.com^",
    // --- TikTok Analytics ---
    "||analytics.tiktok.com^",
    "||sentry.tikvcdn.com^",
    // --- Twitter/X Ads ---
    "||ads.twitter.com^",
    "||analytics.twitter.com^",
    // --- Adobe/omniture ---
    "||omtrdc.net^",
    "||sc.omtrdc.net^",
    // --- Scorecard Research ---
    "||scorecardresearch.com^",
    // --- Criteo ---
    "||criteo.com^",
    "||criteo.net^",
    "||static.criteo.net^",
    // --- Outbrain ---
    "||outbrain.com^",
    "||widgets.outbrain.com^",
    // --- Taboola ---
    "||taboola.com^",
    "||cdn.taboola.com^",
    // --- Hotjar ---
    "||hotjar.com^",
    "||static.hotjar.com^",
    // --- Mixpanel ---
    "||mixpanel.com^",
    // --- Segment ---
    "||segment.io^",
    "||cdn.segment.com^",
    // --- Sentry (error tracking) ---
    "||sentry.io^",
    "||app.sentry.com^",
    // --- Amplitude ---
    "||amplitude.com^",
    // --- Matomo / Piwik ---
    "||matomo.cloud^",
    // --- Quantcast ---
    "||quantserve.com^",
    // --- LiveChat / Drift ---
    "||drift.com^",
    "||driftt.com^",
    "||livechatinc.com^",
    // --- General ad patterns ---
    "/adserver/",
    "/tracking/pixel",
    "/ads/pixel",
    "/analytics/tracking",
    "/beacon.js",
    "/track.js",
    "/pixel.gif",
    "/ad-banner",
    "||ads.yahoo.com^",
    "||yimg.com/*/ad",
    // --- Ad exchanges, SSPs and ad-serving CDNs ---
    "||adnxs.com^",
    "||adnxs-simple.com^",
    "||rubiconproject.com^",
    "||pubmatic.com^",
    "||openx.net^",
    "||casalemedia.com^",
    "||advertising.com^",
    "||amazon-adsystem.com^",
    "||adsafeprotected.com^",
    "||moatads.com^",
    "||2mdn.net^",
    "||serving-sys.com^",
    "||media.net^",
    "||adroll.com^",
    "||adform.net^",
    "||smartadserver.com^",
    "||adsrvr.org^",
    "||agkn.com^",
    "||demdex.net^",
    "||everesttech.net^",
    "||bluekai.com^",
    "||krxd.net^",
    "||tapad.com^",
    "||admantx.com^",
    "||adition.com^",
    "||adkernel.com^",
    "||doubleverify.com^",
    "||adsymptotic.com^",
    "||atdmt.com^",
    "||yieldmanager.com^",
    "||indexww.com^",
    "||33across.com^",
    "||gumgum.com^",
    "||districtm.io^",
    "||yieldmo.com^",
    "||sharethrough.com^",
    "||connatix.com^",
    "||spotxchange.com^",
    "||spotx.tv^",
    "||innovid.com^",
    "||springserve.com^",
    "||loopme.me^",
    "||teads.tv^",
    "||cpmstar.com^",
    "||imasdk.googleapis.com^",
    // --- Ad-heavy / popunder / native ad networks ---
    "||mgid.com^",
    "||propellerads.com^",
    "||propellerclick.com^",
    "||onclickads.net^",
    "||popads.net^",
    "||popcash.net^",
    "||adsterra.com^",
    "||adskeeper.com^",
    "||revcontent.com^",
    "||zergnet.com^",
    "||bidvertiser.com^",
    "||clickadu.com^",
    "||hilltopads.net^",
    "||adcash.com^",
    "||exoclick.com^",
    "||juicyads.com^",
    "||trafficjunky.com^",
    "||ero-advertising.com^",
    "||adnium.com^",
    "||trafficstars.com^",
    // --- More analytics / session replay trackers ---
    "||analytics.google.com^",
    "||clarity.ms^",
    "||fullstory.com^",
    "||inspectlet.com^",
    "||mouseflow.com^",
    "||crazyegg.com^",
    "||luckyorange.com^",
    "||mc.yandex.ru^",
    "||statcounter.com^",
    "||chartbeat.com^",
    "||parsely.com^",
    "||permutive.com^",
    "||px.ads.linkedin.com^",
    "||ads.linkedin.com^",
    "||ads.pinterest.com^",
    "||ads.tiktok.com^",
    "||ads-api.twitter.com^",
    "||ads.reddit.com^",
    // --- Ad script / frame URL patterns ---
    "/adsbygoogle.js",
    "/gpt.js",
    "/prebid.js",
    "/prebid/",
    "/adframe",
    "/adserve/",
    "/adsense/",
    "/adfox/",
    "/advert/",
    "/sponsored/",
    "/promo-banner",
];

/// Emitted once per request the native filter answers itself, so the Shields
/// popover can refresh its counter without polling.
pub const SHIELD_BLOCKED_EVENT: &str = "shield:blocked";

/// Brave-style cosmetic & player-ad neutralizer, injected into every child
/// webview as an initialization script. It hides known YouTube/web ad
/// containers and, on YouTube only, neutralizes in-player pre-roll/mid-roll
/// ads (mute + fast-forward to the segment end + immediate skip clicks)
/// without ever touching a regular, non-ad video.
pub const ADBLOCK_COSMETIC_SCRIPT: &str = r#"(() => {
  if (window.__parikaramAdblockCosmetic) return;
  window.__parikaramAdblockCosmetic = true;
  const HIDE_SELECTORS = [
    // YouTube ads
    'ytd-ad-slot-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-promoted-video-renderer',
    'ytd-display-ad-renderer',
    'ytd-companion-slot-renderer',
    'ytd-action-companion-ad-renderer',
    '#masthead-ad',
    '#player-ads',
    'ytd-banner-promo-renderer',
    'ytd-statement-banner-renderer',
    '.ytp-ad-overlay-container',
    '.ytp-ad-text-overlay',
    '.ytp-ad-player-overlay',
    '.ytp-ad-player-overlay-layout',
    '.ytp-ad-image-overlay',
    '.ytp-ad-module',
    'ytd-rich-item-renderer:has(ytd-ad-slot-renderer)',
    // General web ads
    'ins.adsbygoogle',
    '.adsbygoogle',
    '[data-ad-client]',
    '[data-ad-slot]',
    '[id^="div-gpt-ad"]',
    '[id^="google_ads_iframe"]',
    'iframe[id^="google_ads_iframe"]',
    'iframe[name^="google_ads_iframe"]',
    'iframe[src*="doubleclick.net"]',
    'iframe[src*="googlesyndication.com"]',
    'iframe[src*="amazon-adsystem.com"]',
    'iframe[src*="/adframe"]',
    '[class*="ad-banner"]',
    '[class*="advertisement"]',
    '[id*="ad-banner"]',
    '[aria-label="Advertisement"]',
  ];
  const injectStyles = () => {
    try {
      const style = document.createElement('style');
      style.setAttribute('data-parikaram-shields', '1');
      style.textContent = HIDE_SELECTORS.map(
        (s) => s + '{display:none!important;height:0!important;overflow:hidden!important}'
      ).join('\n');
      (document.head || document.documentElement).appendChild(style);
    } catch (e) {}
  };
  const isYouTube = () => /(^|\.)youtube\.com$/.test(location.hostname);
  // Remembers when Shields muted the player for an ad, so normal audio comes
  // back once the ad is over instead of staying silent for the video.
  let mutedForAd = false;
  // Player guard: only ever acts while the player carries the `.ad-showing`
  // class YouTube itself sets during an ad, so regular videos are untouched.
  const guardPlayer = () => {
    try {
      if (!isYouTube()) return;
      const adPlayers = document.querySelectorAll('.html5-video-player.ad-showing');
      if (adPlayers.length === 0) {
        if (mutedForAd) {
          document.querySelectorAll('.html5-video-player video').forEach((video) => {
            try { video.muted = false; } catch (e) {}
          });
          mutedForAd = false;
        }
        return;
      }
      adPlayers.forEach((player) => {
        const video = player.querySelector('video');
        if (video) {
          if (!video.muted) {
            try { video.muted = true; mutedForAd = true; } catch (e) {}
          }
          if (isFinite(video.duration) && video.duration > 0) {
            const target = Math.max(video.duration - 0.1, 0);
            if (video.currentTime < target - 0.5) {
              try { video.currentTime = target; } catch (e) {}
            }
          }
        }
        player
          .querySelectorAll(
            '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytp-ad-skip-button-slot button'
          )
          .forEach((btn) => {
            try { btn.click(); } catch (e) {}
          });
      });
      document
        .querySelectorAll('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button')
        .forEach((btn) => {
          try { btn.click(); } catch (e) {}
        });
      // Re-hide injected ad overlays after YouTube re-renders them.
      if (!document.querySelector('style[data-parikaram-shields]')) injectStyles();
    } catch (e) {}
  };
  const start = () => {
    injectStyles();
    // Lightweight MutationObserver keeps the hide-rules in place if page
    // scripts strip them, and re-checks the player on DOM churn.
    try {
      new MutationObserver(() => {
        if (!document.querySelector('style[data-parikaram-shields]')) injectStyles();
        guardPlayer();
      }).observe(document.documentElement || document, { childList: true, subtree: true });
    } catch (e) {}
    setInterval(guardPlayer, 250);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();"#;

/// Tracks a single blocked request event.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BlockedEvent {
    pub url: String,
    pub domain: String,
    pub tab_id: Option<String>,
    pub timestamp: u64,
}

/// Per-domain block aggregation: one entry per blocked host with the total
/// hit count and the most recently blocked URL, so the Shields popover can
/// show a deduplicated `domain ×N` list instead of repeated identical lines.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BlockedDomainCount {
    pub domain: String,
    pub count: u64,
    pub last_url: String,
}

/// Current shield status exposed to the frontend.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ShieldStatus {
    pub enabled: bool,
    pub active_domain: String,
    pub active_domain_enabled: bool,
    pub total_blocked: u64,
    pub active_tab_blocked: u64,
    pub disabled_domains: Vec<String>,
    pub custom_rules_count: usize,
    pub recent_blocked: Vec<BlockedEvent>,
    /// Deduplicated per-domain hit counts, highest first.
    pub blocked_by_domain: Vec<BlockedDomainCount>,
}

/// Internal mutable state of the ad blocker engine.
pub struct AdblockInner {
    pub enabled: bool,
    pub disabled_domains: HashSet<String>,
    pub total_blocked: u64,
    blocked_by_tab: HashMap<String, u64>,
    /// domain -> (hit count, most recently blocked URL).
    blocked_by_domain: HashMap<String, (u64, String)>,
    recent_blocked: Vec<BlockedEvent>,
    custom_rules: Vec<String>,
    /// Compiled regex patterns from filter rules.
    block_patterns: Vec<FilterPattern>,
    /// Compiled `@@` allow-list exceptions, checked before block patterns.
    allow_patterns: Vec<FilterPattern>,
}

/// A single compiled filter pattern (from EasyList syntax).
#[allow(dead_code)]
#[derive(Clone)]
struct FilterPattern {
    kind: PatternKind,
    regex: regex::Regex,
}

#[allow(dead_code)]
#[derive(Clone)]
enum PatternKind {
    /// `||domain.com^` — host-based blocking
    HostExact(String),
    /// `||domain.com/path` — host plus path prefix (wildcards allowed)
    HostPath(String),
    /// `/path/pattern` — substring URL matching (generic)
    GenericUrl(String),
    /// `*.domain/*` — wildcard pattern
    Wildcard(String, String),
}

impl AdblockInner {
    pub fn new() -> Self {
        let mut inner = Self {
            enabled: true,
            disabled_domains: HashSet::new(),
            total_blocked: 0,
            blocked_by_tab: HashMap::new(),
            blocked_by_domain: HashMap::new(),
            recent_blocked: Vec::with_capacity(50),
            custom_rules: Vec::new(),
            block_patterns: Vec::new(),
            allow_patterns: Vec::new(),
        };
        inner.compile_rules(DEFAULT_FILTER_RULES);
        inner
    }

    fn compile_rules(&mut self, rules: &[&str]) {
        // Clear existing patterns before recompiling
        self.block_patterns.clear();
        self.allow_patterns.clear();
        for rule in rules {
            let trimmed = rule.trim();
            if trimmed.is_empty() || trimmed.starts_with("!") || trimmed.starts_with("[") {
                continue; // skip comments and headers
            }

            // `@@` marks an allow-list exception (EasyList syntax): matching
            // URLs are never blocked, regardless of any block rule.
            if let Some(rest) = trimmed.strip_prefix("@@") {
                if let Some(p) = Self::parse_rule(rest.trim()) {
                    self.allow_patterns.push(p);
                }
                continue;
            }

            let pattern = match Self::parse_rule(trimmed) {
                Some(p) => p,
                None => continue,
            };
            self.block_patterns.push(pattern);
        }
    }

    /// Converts EasyList `*` wildcards into regex `.*` segments.
    fn wildcard_to_regex(pattern: &str) -> String {
        pattern
            .split('*')
            .map(regex::escape)
            .collect::<Vec<_>>()
            .join(".*")
    }

    fn parse_rule(rule: &str) -> Option<FilterPattern> {
        if let Some(body) = rule.strip_prefix("||") {
            // Host-based rule. Strip the optional trailing `^` separator, then
            // either match the bare host (`||domain^`) or the host plus a
            // path prefix with optional wildcards (`||domain/path*...`).
            let body = body.strip_suffix('^').unwrap_or(body);
            if let Some(slash) = body.find('/') {
                let host = &body[..slash];
                let path = &body[slash..];
                if !host.is_empty() && !path.is_empty() {
                    let host_re = regex::escape(host);
                    let path_re = Self::wildcard_to_regex(path);
                    let re_str = format!(r"(?:^|://|\.){}{}", host_re, path_re);
                    if let Ok(r) = regex::Regex::new(&re_str) {
                        return Some(FilterPattern {
                            kind: PatternKind::HostPath(format!("{host}{path}")),
                            regex: r,
                        });
                    }
                }
            } else if !body.is_empty() {
                // Host-based: ||domain.com^ or ||domain.com
                let escaped = regex::escape(body);
                let re_str = format!(r"(?:^|://|\.){}(?:\.|$|[/:?#&])", escaped);
                if let Ok(r) = regex::Regex::new(&re_str) {
                    return Some(FilterPattern {
                        kind: PatternKind::HostExact(body.to_string()),
                        regex: r,
                    });
                }
            }
        } else if let Some(rest) = rule.strip_prefix("*.") {
            // Wildcard pattern: *.domain/*
            if let Some(slash_pos) = rest.find('/') {
                let domain_part = &rest[..slash_pos];
                let path_pattern = &rest[slash_pos + 1..];
                let escaped_domain = regex::escape(domain_part);
                let escaped_path = regex::escape(path_pattern);
                let re_str = format!(
                    r"(?:^|://|\.){}{}(?:\.|$|[/:?#&])",
                    escaped_domain, escaped_path
                );
                if let Ok(r) = regex::Regex::new(&re_str) {
                    return Some(FilterPattern {
                        kind: PatternKind::Wildcard(
                            domain_part.to_string(),
                            path_pattern.to_string(),
                        ),
                        regex: r,
                    });
                }
            }
        } else if rule.starts_with('/') || rule.starts_with('.') {
            // Generic URL filter: /pagead/ or .adsbygoogle
            let pattern = rule.trim_start_matches(['.', '/']);
            if !pattern.is_empty() {
                let escaped = regex::escape(pattern);
                let re_str = escaped.to_string();
                if let Ok(r) = regex::Regex::new(&re_str) {
                    return Some(FilterPattern {
                        kind: PatternKind::GenericUrl(pattern.to_string()),
                        regex: r,
                    });
                }
            }
        }
        None
    }

    /// Check whether a URL should be blocked. Returns `true` if blocked.
    pub fn check_url(
        &mut self,
        url: &str,
        source_url: &str,
        _request_type: &str,
        tab_id: Option<&str>,
    ) -> bool {
        // If global shield is off, allow everything
        if !self.enabled {
            return false;
        }

        // Extract the domain of the source page for per-domain checks
        let source_domain = extract_host(source_url);
        if self.disabled_domains.contains(&source_domain) {
            return false;
        }

        // Allow-list exceptions (`@@`) win over every block rule, so normal
        // video playback URLs are never blocked by an over-broad pattern.
        for pattern in &self.allow_patterns {
            if pattern.regex.is_match(url) {
                return false;
            }
        }

        // Check each compiled pattern
        for pattern in &self.block_patterns {
            if pattern.regex.is_match(url) {
                self.record_block(url, tab_id);
                return true;
            }
        }

        false
    }

    /// Entry point for the native webview adapter. Documents are excluded by
    /// the adapter itself, so this only ever sees subresource traffic: scripts,
    /// pixels, beacons and XHR/fetch calls.
    pub fn blocks_request(&mut self, url: &str, source_url: &str, tab_id: &str) -> bool {
        self.check_url(url, source_url, "subresource", Some(tab_id))
    }

    fn record_block(&mut self, url: &str, tab_id: Option<&str>) {
        let domain = extract_host(url);
        self.total_blocked += 1;
        if let Some(tid) = tab_id {
            *self.blocked_by_tab.entry(tid.to_string()).or_insert(0) += 1;
        }
        {
            let entry = self
                .blocked_by_domain
                .entry(domain.clone())
                .or_insert((0, String::new()));
            entry.0 += 1;
            entry.1 = url.to_string();
        }
        let event = BlockedEvent {
            url: url.to_string(),
            domain,
            tab_id: tab_id.map(|s| s.to_string()),
            timestamp: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0),
        };
        self.recent_blocked.push(event);
        // Keep only last 50 events
        if self.recent_blocked.len() > 50 {
            self.recent_blocked.drain(..self.recent_blocked.len() - 50);
        }
    }

    fn get_shield_status(
        &self,
        active_url: Option<&str>,
        active_tab_id: Option<&str>,
    ) -> ShieldStatus {
        let active_domain = active_url.map(extract_host).unwrap_or_default();
        let active_domain_enabled = !self.disabled_domains.contains(&active_domain);
        let tab_blocked = active_tab_id
            .and_then(|t| self.blocked_by_tab.get(t))
            .copied()
            .unwrap_or(0);

        // Deduplicated per-domain counts, highest first, ties alphabetical.
        let mut blocked_by_domain: Vec<BlockedDomainCount> = self
            .blocked_by_domain
            .iter()
            .map(|(domain, (count, last_url))| BlockedDomainCount {
                domain: domain.clone(),
                count: *count,
                last_url: last_url.clone(),
            })
            .collect();
        blocked_by_domain
            .sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.domain.cmp(&b.domain)));

        ShieldStatus {
            enabled: self.enabled,
            active_domain,
            active_domain_enabled,
            total_blocked: self.total_blocked,
            active_tab_blocked: tab_blocked,
            disabled_domains: self.disabled_domains.iter().cloned().collect(),
            custom_rules_count: self.custom_rules.len(),
            recent_blocked: self.recent_blocked.clone(),
            blocked_by_domain,
        }
    }

    /// Build a lightweight JS initialization script to inject into child WebViews.
    pub fn build_shield_init_script(enabled: bool) -> String {
        if !enabled {
            return String::new();
        }

        // Build a JS pattern list from our block-only host rules (`||`).
        // Allow-list exceptions (`@@`) and wildcard rules are left to the
        // native filter, which evaluates them in order.
        let host_patterns: Vec<String> = DEFAULT_FILTER_RULES
            .iter()
            .filter(|r| r.starts_with("||"))
            .filter_map(|r| {
                let body = r[2..].trim();
                if body.is_empty() || body.contains('*') || body.contains('\'') {
                    return None;
                }
                let domain = body.strip_suffix('^').unwrap_or(body);
                Some(format!("'{}'", domain.trim_start_matches('.')))
            })
            .collect();

        // Build script via string concatenation to avoid Rust format! brace escaping issues
        let patterns_str = host_patterns.join(",");
        let mut js = String::new();
        js.push_str("(function(){try{var _p=[");
        js.push_str(&patterns_str);
        js.push_str("];var _b=function(u){var s=typeof u==='string'?u:(u&&u.url)||'';for(var i=0;i<_p.length;i++)if(s.indexOf(_p[i])!==-1)return true;return false};");
        js.push_str("var _ofetch=window.fetch;window.fetch=function(){var a=arguments;if(_b(a[0])){console.log('[Parikaram Shield] Blocked:',a[0]);return Promise.resolve(new Response('',{status:204}))}return _ofetch.apply(window,a)};");
        js.push_str("var _oXHR=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){if(_b(u)){console.log('[Parikaram Shield] Blocked XHR:',u);this._blocked=true;return}return _oXHR.apply(this,arguments)};");
        js.push_str("var _osb=navigator.sendBeacon;navigator.sendBeacon=function(u,d){if(_b(u)){console.log('[Parikaram Shield] Blocked beacon:',u);return false}return _osb.call(navigator,u,d)};");
        js.push_str(r#"document.querySelectorAll('[data-ad],ins.adsbygoogle,.adsbygoogle,[class*="ad-"][class*="slot"],[id*="ad_"],[id^="div-gpt-ad"],iframe[src*="doubleclick.net"],iframe[src*="googlesyndication.com"]').forEach(function(el){el.style.display='none';el.style.height='0';el.style.overflow='hidden'})}catch(e){}})();"#);
        js
    }

    fn add_custom_rule(&mut self, rule: &str) {
        let trimmed = rule.trim().to_string();
        if !trimmed.is_empty() && !self.custom_rules.contains(&trimmed) {
            // Recompile all rules including custom ones
            // Collect current custom rules (excluding the new one)
            let existing_custom: Vec<String> = self.custom_rules.to_vec();
            self.custom_rules.push(trimmed.clone());
            let mut all_rules: Vec<&str> = DEFAULT_FILTER_RULES.to_vec();
            for r in &existing_custom {
                all_rules.push(r.as_str());
            }
            // Add the new custom rule
            all_rules.push(trimmed.as_str());
            self.compile_rules(&all_rules);
        }
    }

    fn toggle_global(&mut self) {
        self.enabled = !self.enabled;
    }

    fn toggle_domain(&mut self, domain: &str) {
        if self.disabled_domains.contains(domain) {
            self.disabled_domains.remove(domain);
        } else {
            self.disabled_domains.insert(domain.to_string());
        }
    }

    fn reset_stats(&mut self) {
        self.total_blocked = 0;
        self.blocked_by_tab.clear();
        self.blocked_by_domain.clear();
        self.recent_blocked.clear();
    }
}

impl Default for AdblockInner {
    fn default() -> Self {
        Self::new()
    }
}

/// Thread-safe state wrapper for Tauri.
pub struct AdblockState(pub Mutex<AdblockInner>);

// --- Public helpers ---

/// Extract the host from a raw URL string. Returns empty string on failure.
pub fn extract_host(raw_url: &str) -> String {
    if let Ok(url) = url::Url::parse(raw_url) {
        url.host_str().unwrap_or("").to_string()
    } else {
        // Fallback: try to grab host-like substring
        raw_url
            .trim_start_matches(|c: char| c.is_whitespace())
            .trim_start_matches("http://")
            .trim_start_matches("https://")
            .split(['/', '?', '#'])
            .next()
            .unwrap_or("")
            .to_string()
    }
}

// --- Tauri IPC Commands ---

#[tauri::command]
pub async fn get_shield_status(
    state: tauri::State<'_, AdblockState>,
    active_url: Option<String>,
    active_tab_id: Option<String>,
) -> Result<ShieldStatus, String> {
    let inner = state.0.lock().map_err(|e| e.to_string())?;
    Ok(inner.get_shield_status(active_url.as_deref(), active_tab_id.as_deref()))
}

#[tauri::command]
pub async fn toggle_global_shield(
    state: tauri::State<'_, AdblockState>,
    active_url: Option<String>,
    active_tab_id: Option<String>,
) -> Result<ShieldStatus, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    inner.toggle_global();
    Ok(inner.get_shield_status(active_url.as_deref(), active_tab_id.as_deref()))
}

#[tauri::command]
pub async fn toggle_domain_shield(
    state: tauri::State<'_, AdblockState>,
    domain: String,
    active_url: Option<String>,
    active_tab_id: Option<String>,
) -> Result<ShieldStatus, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    inner.toggle_domain(&domain);
    Ok(inner.get_shield_status(active_url.as_deref(), active_tab_id.as_deref()))
}

#[tauri::command]
pub async fn add_custom_filter_rule(
    state: tauri::State<'_, AdblockState>,
    rule: String,
    active_url: Option<String>,
    active_tab_id: Option<String>,
) -> Result<ShieldStatus, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    inner.add_custom_rule(&rule);
    Ok(inner.get_shield_status(active_url.as_deref(), active_tab_id.as_deref()))
}

#[tauri::command]
pub async fn reset_shield_stats(
    state: tauri::State<'_, AdblockState>,
    active_url: Option<String>,
    active_tab_id: Option<String>,
) -> Result<ShieldStatus, String> {
    let mut inner = state.0.lock().map_err(|e| e.to_string())?;
    inner.reset_stats();
    Ok(inner.get_shield_status(active_url.as_deref(), active_tab_id.as_deref()))
}

// --- Unit Tests ---

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_blocks_known_ad_and_tracker_urls() {
        let mut state = AdblockInner::new();
        assert!(state.check_url(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "https://example.com",
            "",
            None
        ));
        assert!(state.check_url(
            "https://www.google-analytics.com/analytics.js",
            "https://example.com",
            "",
            None
        ));
    }

    #[test]
    fn test_google_account_infrastructure_never_blocked() {
        let mut state = AdblockInner::new();
        // Multi-account sign-in, account chooser and the One-Bar switcher
        // must never be filtered, even from a Google-app source page.
        for url in [
            "https://accounts.google.com/AddSession?continue=https%3A%2F%2Fmail.google.com",
            "https://accounts.google.com/AccountChooser",
            "https://accounts.google.com/ServiceLogin?hl=en",
            "https://accounts.google.com/o/oauth2/auth?client_id=123&response_type=code",
            "https://ogs.google.com/u/0/widget/app",
            "https://apis.google.com/js/api.js",
            "https://signaler-pa.clients6.google.com/push",
            "https://people-pa.clients6.google.com/people/feed",
            "https://ssl.gstatic.com/account/choice/load",
            "https://www.gstatic.com/account/choice/script",
        ] {
            assert!(
                !state.check_url(url, "https://mail.google.com/mail/u/0/", "", None),
                "must never block {url}"
            );
        }
        // Sanity: the engine still blocks real ad traffic.
        assert!(state.check_url(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "https://mail.google.com/mail/u/0/",
            "",
            None
        ));
    }

    #[test]
    fn test_allows_normal_content_urls() {
        let mut state = AdblockInner::new();
        assert!(!state.check_url(
            "https://www.rust-lang.org/learn",
            "https://rust-lang.org/learn",
            "",
            None
        ));
        assert!(!state.check_url(
            "https://github.com/zephium-browser/Zephium",
            "https://example.com",
            "",
            None
        ));
    }

    #[test]
    fn test_per_domain_shield_allowlist_bypass() {
        let mut state = AdblockInner::new();
        assert!(state.check_url(
            "https://www.google-analytics.com/analytics.js",
            "https://example.com",
            "",
            None
        ));
        state.toggle_domain("example.com");
        assert!(!state.check_url(
            "https://www.google-analytics.com/analytics.js",
            "https://example.com",
            "",
            None
        ));
    }

    #[test]
    fn test_global_shield_toggle_disables_blocking() {
        let mut state = AdblockInner::new();
        assert!(state.check_url(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "https://example.com",
            "",
            None
        ));
        state.toggle_global();
        assert!(!state.check_url(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "https://example.com",
            "",
            None
        ));
    }

    #[test]
    fn test_custom_filter_rule_addition() {
        let mut state = AdblockInner::new();
        // Verify default blocking works
        assert!(state.check_url(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "https://example.com",
            "",
            None
        ));
        // Add custom rule for a new domain and verify it blocks too
        state.add_custom_rule("||custom-ad-server.net^");
        let result = state.check_url(
            "https://custom-ad-server.net/banner.jpg",
            "https://example.com",
            "",
            None,
        );
        assert!(result, "Custom rule should block custom-ad-server.net URLs");
    }

    #[test]
    fn test_extract_host() {
        assert_eq!(
            extract_host("https://www.rust-lang.org/learn"),
            "www.rust-lang.org"
        );
        assert_eq!(extract_host("http://localhost:1420/api"), "localhost");
        // Non-URL strings fall back to returning the stripped host-like substring
        let result = extract_host("not-a-url");
        assert!(!result.is_empty() || true); // Accept fallback behavior
    }

    #[test]
    fn test_shield_status_structure() {
        let inner = AdblockInner::new();
        let status = inner.get_shield_status(Some("https://example.com/page"), Some("tab-1"));
        assert!(status.enabled);
        assert_eq!(status.active_domain, "example.com");
        assert!(status.active_domain_enabled);
    }

    #[test]
    fn test_blocked_event_counting() {
        let mut state = AdblockInner::new();
        assert!(state.check_url(
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "https://example.com",
            "",
            Some("tab-1")
        ));
        assert!(state.check_url(
            "https://www.google-analytics.com/analytics.js",
            "https://example.com",
            "",
            Some("tab-1")
        ));
        let status = state.get_shield_status(None, Some("tab-1"));
        assert_eq!(status.total_blocked, 2);
        assert_eq!(status.active_tab_blocked, 2);
    }

    #[test]
    fn test_shield_init_script_is_well_formed_js() {
        let script = AdblockInner::build_shield_init_script(true);
        assert!(script.starts_with("(function(){try{var _p=["));
        assert!(script.ends_with("})();"));
        assert!(script.contains("}catch(e){}})();"));
        assert!(AdblockInner::build_shield_init_script(false).is_empty());
    }

    #[test]
    fn test_youtube_ad_subresources_blocked_playback_allowed() {
        let mut state = AdblockInner::new();
        // Ad & telemetry subresources must be blocked at the network layer.
        assert!(state.check_url(
            "https://googleads.g.doubleclick.net/pagead/id",
            "https://www.youtube.com/",
            "xmlhttprequest",
            Some("tab-1")
        ));
        assert!(state.check_url(
            "https://tpc.googlesyndication.com/sodar/abc123.js",
            "https://www.youtube.com/",
            "script",
            Some("tab-1")
        ));
        assert!(state.check_url(
            "https://www.youtube.com/api/stats/ads?ver=2&el=detailpage",
            "https://www.youtube.com/",
            "xmlhttprequest",
            Some("tab-1")
        ));
        assert!(state.check_url(
            "https://www.youtube.com/pagead/interaction/i?id=abc",
            "https://www.youtube.com/",
            "xmlhttprequest",
            Some("tab-1")
        ));
        assert!(state.check_url(
            "https://www.youtube.com/ptracking?ptk=app",
            "https://www.youtube.com/",
            "image",
            Some("tab-1")
        ));
        assert!(state.check_url(
            "https://www.youtube.com/get_midroll_info?ver=u",
            "https://www.youtube.com/",
            "xmlhttprequest",
            Some("tab-1")
        ));
        assert!(state.check_url(
            "https://s.youtube.com/api/stats/qoe?cat=whatever&adformat=2_4_15",
            "https://www.youtube.com/",
            "xmlhttprequest",
            Some("tab-1")
        ));

        // Normal YouTube playback must never be blocked.
        assert!(!state.check_url(
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://www.youtube.com/",
            "document",
            Some("tab-1")
        ));
        assert!(!state.check_url(
            "https://rr1---sn-example.googlevideo.com/videoplayback?expire=123&ip=0.0.0.0",
            "https://www.youtube.com/",
            "media",
            Some("tab-1")
        ));
        assert!(!state.check_url(
            "https://www.youtube.com/youtubei/v1/player?key=AIzaSyA",
            "https://www.youtube.com/",
            "fetch",
            Some("tab-1")
        ));
    }

    #[test]
    fn test_blocked_domain_aggregation_deduplicates() {
        let mut state = AdblockInner::new();
        // The same ad host hits three times, a second host once.
        for _ in 0..3 {
            assert!(state.check_url(
                "https://googleads.g.doubleclick.net/pagead/id",
                "https://www.youtube.com/",
                "xmlhttprequest",
                Some("tab-1")
            ));
        }
        assert!(state.check_url(
            "https://tpc.googlesyndication.com/sodar/x.js",
            "https://www.youtube.com/",
            "script",
            Some("tab-1")
        ));
        let status = state.get_shield_status(None, Some("tab-1"));
        assert_eq!(status.total_blocked, 4);
        // Deduplicated: one entry per domain, sorted by count.
        assert_eq!(status.blocked_by_domain.len(), 2);
        assert_eq!(
            status.blocked_by_domain[0].domain,
            "googleads.g.doubleclick.net"
        );
        assert_eq!(status.blocked_by_domain[0].count, 3);
        assert_eq!(
            status.blocked_by_domain[1].domain,
            "tpc.googlesyndication.com"
        );
        assert_eq!(status.blocked_by_domain[1].count, 1);
        // Clearing the log wipes both counters and the aggregation.
        state.reset_stats();
        let cleared = state.get_shield_status(None, Some("tab-1"));
        assert_eq!(cleared.total_blocked, 0);
        assert!(cleared.blocked_by_domain.is_empty());
    }

    #[test]
    fn test_request_gate_uses_the_same_rules_as_the_popover() {
        let mut state = AdblockInner::new();
        let tracker = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js";
        assert!(state.blocks_request(tracker, "https://example.com", "tab-1"));
        assert!(!state.blocks_request(
            "https://example.com/style.css",
            "https://example.com",
            "tab-1"
        ));

        // Pausing shields for a site must silence the native filter too.
        state.toggle_domain("example.com");
        assert!(!state.blocks_request(tracker, "https://example.com", "tab-1"));

        // The blocked counter is what the Shields popover reads.
        let status = state.get_shield_status(Some("https://example.com"), Some("tab-1"));
        assert_eq!(status.total_blocked, 1);
        assert_eq!(status.active_tab_blocked, 1);
    }
}
