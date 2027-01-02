//! GitHub Releases update check used by the TopBar update indicator.
//!
//! The signed `tauri-plugin-updater` flow (configured in `tauri.conf.json`)
//! is the primary install path; this module provides a resilient fallback
//! check straight against the GitHub Releases API so users without a signed
//! `latest.json` can still be told an update exists and download the
//! platform installer through Parikaram's own Download Manager.

use serde::Serialize;

const RELEASES_LATEST_URL: &str =
    "https://api.github.com/repos/Aumnamaha/Parikaram/releases/latest";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubReleaseAsset {
    pub name: String,
    pub browser_download_url: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubReleaseUpdate {
    pub tag_name: String,
    pub latest_version: String,
    pub current_version: String,
    pub update_available: bool,
    pub html_url: String,
    pub published_at: Option<String>,
    pub assets: Vec<GithubReleaseAsset>,
}

/// Parses the leading `major.minor.patch` of a version string, tolerating a
/// leading `v`, build/pre-release suffixes, and trailing junk. Missing
/// components count as `0`, so `"0.4"` compares as `0.4.0`.
fn version_triple(raw: &str) -> (u64, u64, u64) {
    let cleaned = raw.trim().trim_start_matches(['v', 'V']);
    let mut parts = cleaned.split(['-', '+', '.']);
    let mut next = || {
        parts
            .next()
            .and_then(|p| p.parse::<u64>().ok())
            .unwrap_or(0)
    };
    (next(), next(), next())
}

/// `true` when `latest` is strictly newer than `current` by numeric semver
/// comparison of the first three components.
pub fn is_newer_version(latest: &str, current: &str) -> bool {
    version_triple(latest) > version_triple(current)
}

/// Strips an optional leading `v`/`V` from a release tag.
pub fn strip_tag_prefix(tag: &str) -> String {
    tag.trim().trim_start_matches(['v', 'V']).to_string()
}

/// Queries the GitHub Releases "latest" endpoint with a proper `User-Agent`
/// (GitHub rejects the default reqwest UA with 403) and compares its tag
/// against the compiled app version.
#[tauri::command]
pub async fn check_github_release_update() -> Result<GithubReleaseUpdate, String> {
    let client = reqwest::Client::new();
    let resp = client
        .get(RELEASES_LATEST_URL)
        .header("User-Agent", "Parikaram")
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("GitHub release check failed: {e}"))?;

    let status = resp.status();
    if status == reqwest::StatusCode::FORBIDDEN || status == reqwest::StatusCode::TOO_MANY_REQUESTS
    {
        return Err(format!(
            "GitHub is rate-limiting release checks (HTTP {status}). Try again later."
        ));
    }
    if !status.is_success() {
        return Err(format!("GitHub returned HTTP {status}."));
    }

    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid GitHub release payload: {e}"))?;

    let tag_name = body
        .get("tag_name")
        .and_then(|v| v.as_str())
        .filter(|t| !t.trim().is_empty())
        .ok_or_else(|| "GitHub release payload has no tag_name".to_string())?
        .to_string();

    let assets = body
        .get("assets")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|asset| {
                    let name = asset.get("name")?.as_str()?;
                    let url = asset.get("browser_download_url")?.as_str()?;
                    Some(GithubReleaseAsset {
                        name: name.to_string(),
                        browser_download_url: url.to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let latest_version = strip_tag_prefix(&tag_name);
    Ok(GithubReleaseUpdate {
        update_available: is_newer_version(&latest_version, &current_version),
        tag_name,
        latest_version,
        current_version,
        html_url: body
            .get("html_url")
            .and_then(|v| v.as_str())
            .unwrap_or("https://github.com/Aumnamaha/Parikaram/releases/latest")
            .to_string(),
        published_at: body
            .get("published_at")
            .and_then(|v| v.as_str())
            .map(String::from),
        assets,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_newer_version_basic() {
        assert!(!is_newer_version("0.3.22", "0.3.23"));
        assert!(is_newer_version("0.3.23", "0.3.22"));
        assert!(is_newer_version("1.0.0", "0.9.9"));
        assert!(!is_newer_version("0.3.22", "0.3.22"));
        assert!(is_newer_version("0.4", "0.3.9"));
        assert!(is_newer_version("1.2.3", "1.2.2.9"));
    }

    #[test]
    fn test_is_newer_version_tolerates_prefixes_and_suffixes() {
        assert!(is_newer_version("v0.3.23", "0.3.22"));
        assert!(is_newer_version("V1.0.0", "0.9.9"));
        assert!(is_newer_version("0.4.0-rc1", "0.3.9"));
        assert!(!is_newer_version("0.4.0-rc1", "0.4.0"));
        assert!(is_newer_version("0.3.23+build5", "0.3.22"));
        assert!(!is_newer_version("nightly", "0.0.1"));
    }

    #[test]
    fn test_strip_tag_prefix() {
        assert_eq!(strip_tag_prefix("v0.3.23"), "0.3.23");
        assert_eq!(strip_tag_prefix("V0.3.23"), "0.3.23");
        assert_eq!(strip_tag_prefix("0.3.23"), "0.3.23");
        assert_eq!(strip_tag_prefix("  v1.0.0 "), "1.0.0");
    }
}
