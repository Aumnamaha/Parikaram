//! Daily Spotlight wallpaper.
//!
//! Single-slot storage: only `current.jpg` + `state.json` live on disk. Every
//! download lands in `current.tmp` first and is renamed over `current.jpg`, so
//! disk use never grows and a half-written image is never served.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

const BING_URL: &str = "https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=en-IN";
const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
                          (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
/// Hourly re-check so a browser left open past midnight still rolls over.
const CHECK_SECONDS: u64 = 60 * 60;
const IMAGE_NAME: &str = "current.jpg";
const STATE_NAME: &str = "state.json";
const TEMP_NAME: &str = "current.tmp";

pub const UPDATED_EVENT: &str = "wallpaper-updated";

static FETCHING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct WallpaperState {
    pub date: String,
    pub title: String,
    pub copyright: String,
    pub image_path: String,
}

#[derive(Deserialize)]
struct BingResponse {
    #[serde(default)]
    images: Vec<BingImage>,
}

#[derive(Deserialize)]
struct BingImage {
    #[serde(default)]
    urlbase: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    copyright: String,
}

fn wallpaper_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("parikaram"))
        .join("wallpaper")
}

fn image_file(dir: &Path) -> PathBuf {
    dir.join(IMAGE_NAME)
}

fn state_file(dir: &Path) -> PathBuf {
    dir.join(STATE_NAME)
}

/// Local calendar day. The user's midnight decides when the image rolls over.
fn today_local() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

fn read_cached(dir: &Path) -> Option<WallpaperState> {
    let image_path = image_file(dir);
    if !image_path.is_file() {
        return None;
    }
    let raw = std::fs::read_to_string(state_file(dir)).ok()?;
    let mut state: WallpaperState = serde_json::from_str(&raw).ok()?;
    if state.date.trim().is_empty() {
        return None;
    }
    // Trust the disk path, not whatever the metadata recorded.
    state.image_path = image_path.to_string_lossy().to_string();
    Some(state)
}

/// Rename over the target. Windows can briefly refuse while the webview still
/// reads the old file, so retry a few times before giving up.
fn replace_file(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut last_err = None;
    for _ in 0..6 {
        match std::fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(err) => {
                last_err = Some(err);
                std::thread::sleep(Duration::from_millis(120));
            }
        }
    }
    let _ = std::fs::remove_file(from);
    Err(last_err.unwrap_or_else(|| std::io::Error::other("rename failed")))
}

fn save_state(dir: &Path, state: &WallpaperState) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec_pretty(state).map_err(|e| e.to_string())?;
    let tmp = dir.join("state.tmp");
    std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    replace_file(&tmp, &state_file(dir)).map_err(|e| e.to_string())
}

/// Downloads today's Bing image into the single slot and records the metadata.
async fn fetch_daily(dir: &Path) -> Result<WallpaperState, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(25))
        .user_agent(USER_AGENT)
        .build()
        .map_err(|e| e.to_string())?;

    let meta: BingResponse = client
        .get(BING_URL)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let image = meta
        .images
        .into_iter()
        .next()
        .ok_or("Bing returned no images")?;
    if image.urlbase.trim().is_empty() {
        return Err("Bing image urlbase is empty".into());
    }

    let url = format!("https://www.bing.com{}_1920x1080.jpg", image.urlbase);
    let bytes = client
        .get(&url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .bytes()
        .await
        .map_err(|e| e.to_string())?;
    if bytes.len() < 1024 {
        return Err("Bing wallpaper image was empty".into());
    }

    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = dir.join(TEMP_NAME);
    std::fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
    let image_path = image_file(dir);
    replace_file(&tmp, &image_path).map_err(|e| e.to_string())?;

    let title = image.title.trim();
    let state = WallpaperState {
        date: today_local(),
        title: if title.is_empty() {
            "Bing Spotlight".to_string()
        } else {
            title.to_string()
        },
        copyright: image.copyright.trim().to_string(),
        image_path: image_path.to_string_lossy().to_string(),
    };
    save_state(dir, &state)?;
    Ok(state)
}

/// Replaces a stale or missing image. Returns the new state only when the
/// image actually changed; failures keep the cached slot untouched.
async fn refresh_if_stale(app: &AppHandle) -> Option<WallpaperState> {
    let dir = wallpaper_dir(app);
    let today = today_local();
    if let Some(cached) = read_cached(&dir) {
        if cached.date == today {
            return None;
        }
    }
    // One download at a time: startup check and the renderer can race.
    if FETCHING.swap(true, Ordering::SeqCst) {
        return None;
    }
    let _guard = FetchGuard;

    match fetch_daily(&dir).await {
        Ok(state) => {
            eprintln!("[wallpaper] {} — {}", state.date, state.title);
            let _ = app.emit(UPDATED_EVENT, state.clone());
            Some(state)
        }
        Err(err) => {
            eprintln!("[wallpaper] refresh failed, keeping cached image: {err}");
            None
        }
    }
}

struct FetchGuard;

impl Drop for FetchGuard {
    fn drop(&mut self) {
        FETCHING.store(false, Ordering::SeqCst);
    }
}

/// Cached state is returned at once so the New Tab Page paints without waiting
/// on the network. A stale image is refreshed in the background and announced
/// with `wallpaper-updated`.
#[tauri::command]
pub async fn get_daily_wallpaper(app: AppHandle) -> Option<WallpaperState> {
    match read_cached(&wallpaper_dir(&app)) {
        Some(state) if state.date == today_local() => Some(state),
        Some(state) => {
            // Stale slot: paint today's page with the old photo, swap later.
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                refresh_if_stale(&handle).await;
            });
            Some(state)
        }
        // Nothing to show yet: the only case that waits for the network.
        None => refresh_if_stale(&app).await,
    }
}

/// Startup check plus an hourly tick, so a browser kept open past midnight
/// still shows the new day's image.
pub fn spawn_daily_checker(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            refresh_if_stale(&app).await;
            tokio::time::sleep(Duration::from_secs(CHECK_SECONDS)).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("parikaram-wallpaper-{name}"));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn cache_requires_both_image_and_metadata() {
        let dir = temp_dir("cache");
        assert!(read_cached(&dir).is_none());

        let state = WallpaperState {
            date: "2026-12-14".into(),
            title: "Lake".into(),
            copyright: "Bing".into(),
            image_path: "ignored".into(),
        };
        save_state(&dir, &state).unwrap();
        // state.json without current.jpg is not a usable cache.
        assert!(read_cached(&dir).is_none());

        std::fs::write(image_file(&dir), b"jpeg").unwrap();
        let cached = read_cached(&dir).expect("cached state");
        assert_eq!(cached.date, "2026-12-14");
        assert_eq!(cached.image_path, image_file(&dir).to_string_lossy());
    }

    #[test]
    fn image_replacement_overwrites_the_single_slot() {
        let dir = temp_dir("replace");
        std::fs::write(image_file(&dir), b"first").unwrap();
        std::fs::write(dir.join(TEMP_NAME), b"second").unwrap();
        replace_file(&dir.join(TEMP_NAME), &image_file(&dir)).unwrap();
        assert_eq!(std::fs::read(image_file(&dir)).unwrap(), b"second");
        assert!(!dir.join(TEMP_NAME).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn today_is_a_local_iso_day() {
        let today = today_local();
        assert_eq!(today.len(), 10);
        assert_eq!(&today[4..5], "-");
        assert_eq!(&today[7..8], "-");
    }
}
