use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::SystemTime;

use super::wav::{load_wav, SampleData};

pub const MAX_DECODED_FRAMES: usize = 48_000 * 60 * 8;

static LIVE_ENTRIES: AtomicUsize = AtomicUsize::new(0);
static DECODED_FRAMES: AtomicUsize = AtomicUsize::new(0);

#[derive(Clone, Debug, Eq, Hash, PartialEq)]
struct CacheKey {
    path: PathBuf,
    len: u64,
    modified: Option<SystemTime>,
}

struct CacheEntry {
    data: Weak<SampleData>,
    frames: usize,
}

pub struct SampleCache;

impl SampleCache {
    pub fn load(path: &Path, target_rate: u32) -> Result<Arc<SampleData>, String> {
        let metadata = std::fs::metadata(path)
            .map_err(|error| format!("cannot open sample `{}`: {error}", path.display()))?;
        let key = CacheKey {
            path: path.to_path_buf(),
            len: metadata.len(),
            modified: metadata.modified().ok(),
        };
        let cache = Self::cache();

        {
            let mut cache = cache.lock().expect("sample cache");

            Self::prune(&mut cache);

            if let Some(entry) = cache.get(&key) {
                if let Some(data) = entry.data.upgrade() {
                    return Ok(data);
                }
            }
        }

        let decoded = Arc::new(load_wav(path, target_rate)?);
        let frames = decoded.frames;
        let mut cache = cache.lock().expect("sample cache");

        Self::prune(&mut cache);

        let live_frames: usize = cache
            .values()
            .filter_map(|entry| entry.data.upgrade())
            .map(|data| data.frames)
            .sum();

        if live_frames.saturating_add(frames) > MAX_DECODED_FRAMES {
            return Err(format!(
                "sampler cache budget exceeded: {} + {frames} frames",
                live_frames
            ));
        }

        cache.insert(
            key,
            CacheEntry {
                data: Arc::downgrade(&decoded),
                frames,
            },
        );
        DECODED_FRAMES.store(live_frames + frames, Ordering::Relaxed);
        LIVE_ENTRIES.store(cache.len(), Ordering::Relaxed);

        Ok(decoded)
    }

    pub fn stats() -> (usize, usize) {
        let cache = Self::cache().lock().expect("sample cache");
        let entries = cache.len();
        let frames: usize = cache
            .values()
            .filter_map(|entry| entry.data.upgrade())
            .map(|data| data.frames)
            .sum();

        (entries, frames)
    }

    fn cache() -> &'static Mutex<HashMap<CacheKey, CacheEntry>> {
        static CACHE: OnceLock<Mutex<HashMap<CacheKey, CacheEntry>>> = OnceLock::new();

        CACHE.get_or_init(|| Mutex::new(HashMap::new()))
    }

    fn prune(cache: &mut HashMap<CacheKey, CacheEntry>) {
        cache.retain(|_, entry| entry.data.strong_count() > 0);

        let frames: usize = cache.values().map(|entry| entry.frames).sum();
        DECODED_FRAMES.store(frames, Ordering::Relaxed);
        LIVE_ENTRIES.store(cache.len(), Ordering::Relaxed);
    }
}
