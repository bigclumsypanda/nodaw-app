use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use nodaw_plugin_ipc::client::fingerprint;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct Remembered {
    plugins: BTreeMap<String, RealtimeOnly>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RealtimeOnly {
    file: String,
    fingerprint: String,
}

#[derive(Default)]
pub struct RenderModes {
    remembered: Mutex<Remembered>,
    suspected: Mutex<BTreeMap<String, RealtimeOnly>>,
    path: Mutex<Option<PathBuf>>,
    #[cfg(test)]
    learned: AtomicU64,
    stops: AtomicU64,
}

impl RenderModes {
    pub fn keep_in(&self, path: PathBuf) {
        let stored: Remembered = std::fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        let mut remembered = self.remembered.lock().expect("render modes");

        for (id, entry) in stored.plugins {
            remembered.plugins.entry(id).or_insert(entry);
        }

        *self.path.lock().expect("render modes") = Some(path);
    }

    pub fn offline_allowed(&self, plugin_id: &str, file: &str) -> bool {
        let remembered = self.remembered.lock().expect("render modes");

        remembered.plugins.get(plugin_id).is_none_or(|entry| {
            entry.file != file || Some(&entry.fingerprint) != fingerprint(Path::new(file)).as_ref()
        })
    }

    // Learned only on a second stop: other stops (out of memory, killed) are not the mode's; sfizz learned from one left voices sounding.
    pub fn stopped_offline(&self, plugin_id: &str, file: &str) {
        let entry = RealtimeOnly {
            file: file.to_string(),
            fingerprint: fingerprint(Path::new(file)).unwrap_or_default(),
        };
        let again = {
            let mut suspected = self.suspected.lock().expect("render modes");
            let again = suspected.get(plugin_id).is_some_and(|known| {
                known.file == entry.file && known.fingerprint == entry.fingerprint
            });

            if !again {
                suspected.insert(plugin_id.to_string(), entry);
            }

            again
        };

        if again {
            self.learn(plugin_id, file);
        } else {
            self.stops.fetch_add(1, Ordering::AcqRel);
            log::warn!("plugin {plugin_id} stopped in the offline render mode: it renders offline once more");
        }
    }

    pub fn learn(&self, plugin_id: &str, file: &str) {
        let entry = RealtimeOnly {
            file: file.to_string(),
            fingerprint: fingerprint(Path::new(file)).unwrap_or_default(),
        };
        let mut remembered = self.remembered.lock().expect("render modes");

        remembered.plugins.insert(plugin_id.to_string(), entry);
        #[cfg(test)]
        self.learned.fetch_add(1, Ordering::AcqRel);
        self.stops.fetch_add(1, Ordering::AcqRel);
        log::warn!("plugin {plugin_id} crashed in the offline render mode: it renders in the realtime mode from now on");
        self.save(&remembered);
    }

    fn save(&self, remembered: &Remembered) {
        let Some(path) = self.path.lock().expect("render modes").clone() else {
            return;
        };
        let saved = path
            .parent()
            .map_or(Ok(()), std::fs::create_dir_all)
            .and_then(|_| {
                std::fs::write(
                    &path,
                    serde_json::to_vec_pretty(remembered).unwrap_or_default(),
                )
            });

        if let Err(error) = saved {
            log::warn!("the render mode memory was not saved: {error}");
        }
    }

    pub fn forget(&self, plugin_id: &str) {
        self.suspected
            .lock()
            .expect("render modes")
            .remove(plugin_id);

        let mut remembered = self.remembered.lock().expect("render modes");

        if remembered.plugins.remove(plugin_id).is_some() {
            self.save(&remembered);
        }
    }

    #[cfg(test)]
    pub fn learned(&self) -> u64 {
        self.learned.load(Ordering::Acquire)
    }

    pub fn stops(&self) -> u64 {
        self.stops.load(Ordering::Acquire)
    }

    pub fn retrying<T, E>(&self, mut render: impl FnMut() -> Result<T, E>) -> Result<T, E> {
        let mut before = self.stops();
        let mut result = render();

        for _ in 0..RETRIES {
            if result.is_ok() || self.stops() == before {
                break;
            }

            before = self.stops();
            result = render();
        }

        result
    }
}

pub const RETRIES: usize = 2;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_stop_is_a_suspicion_and_a_second_one_is_learned() {
        let plugin = tempfile::NamedTempFile::new().expect("plugin file");
        let file = plugin.path().to_string_lossy().into_owned();
        let modes = RenderModes::default();

        modes.stopped_offline("a", &file);

        assert!(
            modes.offline_allowed("a", &file),
            "renders offline once more"
        );
        assert_eq!((modes.learned(), modes.stops()), (0, 1));

        modes.stopped_offline("a", &file);

        assert!(!modes.offline_allowed("a", &file));
        assert_eq!((modes.learned(), modes.stops()), (1, 2));

        modes.forget("a");
        modes.stopped_offline("a", &file);

        assert!(modes.offline_allowed("a", &file));
    }
}
