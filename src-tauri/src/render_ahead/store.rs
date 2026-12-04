use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};

use crate::filesystem::sparse::allocated_len;
use crate::plugin_host::FrozenStore;

use super::mapped::MappedStem;

pub struct BounceStore {
    pub(super) stems: FrozenStore,
    pub(super) regions: FrozenStore,
    mapped: Mutex<HashMap<String, Weak<MappedStem>>>,
    in_use: Mutex<HashMap<String, usize>>,
    pinned: Mutex<Vec<String>>,
    owners: Mutex<Option<HashMap<String, BTreeSet<String>>>>,
    preparing: Mutex<HashMap<String, Weak<Mutex<()>>>>,
}

pub struct InUse<'a> {
    store: &'a BounceStore,
    keys: Vec<String>,
}

impl Drop for InUse<'_> {
    fn drop(&mut self) {
        self.store.release_keys(&self.keys);
    }
}

impl BounceStore {
    pub fn new(cache_dir: &Path) -> Self {
        let folder = cache_dir.join("bounced");

        Self {
            stems: FrozenStore::at(folder.clone(), "@bounced/"),
            regions: FrozenStore::at(folder.join("regions"), "@bounce-region/"),
            mapped: Mutex::new(HashMap::new()),
            in_use: Mutex::new(HashMap::new()),
            pinned: Mutex::new(Vec::new()),
            owners: Mutex::new(None),
            preparing: Mutex::new(HashMap::new()),
        }
    }

    pub fn preparation(&self, key: &str) -> Arc<Mutex<()>> {
        let mut preparing = self.preparing.lock().expect("preparations");

        preparing.retain(|_, lock| lock.strong_count() > 0);

        if let Some(lock) = preparing.get(key).and_then(Weak::upgrade) {
            return lock;
        }

        let lock = Arc::new(Mutex::new(()));

        preparing.insert(key.to_owned(), Arc::downgrade(&lock));

        lock
    }

    pub fn use_keys(&self, keys: Vec<String>) -> InUse<'_> {
        self.hold_keys(&keys);

        InUse { store: self, keys }
    }

    pub fn hold_keys(&self, keys: &[String]) {
        let mut in_use = self.in_use.lock().expect("bounces in use");

        for key in keys {
            *in_use.entry(key.clone()).or_insert(0) += 1;
        }
    }

    pub fn release_keys(&self, keys: &[String]) {
        let mut in_use = self.in_use.lock().expect("bounces in use");

        for key in keys {
            if let Some(count) = in_use.get_mut(key) {
                *count -= 1;

                if *count == 0 {
                    in_use.remove(key);
                }
            }
        }
    }

    pub fn path_of(&self, key: &str) -> String {
        self.stems.path_of(key)
    }

    pub fn prepared_file(&self, path: &str) -> Option<PathBuf> {
        let key = self.stems.hash_of(path)?;

        self.stems.verify(key).map(|_| self.stems.file(key))
    }

    pub fn owns(&self, path: &str) -> bool {
        self.stems.hash_of(path).is_some()
    }

    pub fn map(&self, path: &str) -> Result<Arc<MappedStem>, String> {
        let key = self
            .stems
            .hash_of(path)
            .ok_or_else(|| format!("`{path}` is not a prepared track"))?;
        let mut mapped = self.mapped.lock().expect("mapped stems");

        mapped.retain(|_, stem| stem.strong_count() > 0);

        if let Some(stem) = mapped.get(key).and_then(Weak::upgrade) {
            return Ok(stem);
        }

        self.stems.verify(key).ok_or_else(|| {
            format!("prepared track {key} is missing or damaged; it is prepared again")
        })?;

        let stem = MappedStem::open(&self.stems.file(key), true)?;

        mapped.insert(key.to_owned(), Arc::downgrade(&stem));

        Ok(stem)
    }

    pub fn usage(&self) -> u64 {
        [&self.stems, &self.regions]
            .iter()
            .map(|store| folder_bytes(store.dir()))
            .sum()
    }

    pub fn tag(&self, project: &str, keys: &[String]) {
        let mut owners = self.owners.lock().expect("bounce owners");
        let owners = owners.get_or_insert_with(|| read_owners(&self.owners_file()));
        let mut changed = false;

        for key in keys {
            changed |= owners
                .entry(key.clone())
                .or_default()
                .insert(project.to_owned());
        }

        if changed {
            write_owners(&self.owners_file(), owners);
        }
    }

    pub fn project_usage(&self, project: &str) -> u64 {
        let mut owners = self.owners.lock().expect("bounce owners");
        let owners = owners.get_or_insert_with(|| read_owners(&self.owners_file()));
        let mut bytes = 0;
        let mut gone = Vec::new();

        for (key, projects) in owners.iter() {
            let sizes: Vec<u64> = [&self.stems, &self.regions]
                .iter()
                .filter_map(|store| file_bytes(&store.file(key)))
                .collect();

            if sizes.is_empty() {
                gone.push(key.clone());
            } else if projects.contains(project) {
                bytes += sizes.iter().sum::<u64>();
            }
        }

        if !gone.is_empty() {
            for key in &gone {
                owners.remove(key);
            }

            write_owners(&self.owners_file(), owners);
        }

        bytes
    }

    fn owners_file(&self) -> PathBuf {
        self.stems.dir().join("owners.json")
    }

    pub fn stored(&self, keys: &[String]) -> Vec<(String, String, u64)> {
        keys.iter()
            .filter_map(|key| {
                let frames = self.stems.verify(key)?;

                self.stems.touch(key);

                Some((key.clone(), self.path_of(key), frames))
            })
            .collect()
    }

    pub fn budget(&self) -> Option<u64> {
        let dir = [self.stems.dir(), self.stems.dir().parent()?]
            .into_iter()
            .find(|dir| dir.exists())?;
        let available = fs4::available_space(dir).ok()?;
        let total = fs4::total_space(dir).ok()?;
        let reserve =
            (total / 10).clamp(super::DISK_RESERVE_MIN_BYTES, super::DISK_RESERVE_MAX_BYTES);

        Some(self.usage() + available.saturating_sub(reserve))
    }

    pub fn prune_to_disk(&self) -> u64 {
        self.budget().map_or(0, |budget| self.prune(budget))
    }

    pub fn prune(&self, budget: u64) -> u64 {
        let mut kept: Vec<String> = self
            .mapped
            .lock()
            .expect("mapped stems")
            .iter()
            .filter(|(_, stem)| stem.strong_count() > 0)
            .map(|(key, _)| key.clone())
            .collect();

        kept.extend(self.in_use.lock().expect("bounces in use").keys().cloned());
        kept.extend(self.pinned.lock().expect("pinned bounces").iter().cloned());

        let stems = folder_bytes(self.stems.dir());
        let freed = self
            .regions
            .prune_keeping(budget.saturating_sub(stems), &kept);
        let regions = folder_bytes(self.regions.dir());

        freed
            + self
                .stems
                .prune_keeping(budget.saturating_sub(regions), &kept)
    }

    pub fn pin(&self, keys: Vec<String>) {
        let mut kept = keys.clone();

        kept.extend(self.in_use.lock().expect("bounces in use").keys().cloned());
        *self.pinned.lock().expect("pinned bounces") = keys;
        self.regions.prune_keeping(0, &kept);
    }
}

fn file_bytes(file: &Path) -> Option<u64> {
    let metadata = std::fs::metadata(file).ok()?;

    Some(allocated_len(file, &metadata))
}

fn read_owners(file: &Path) -> HashMap<String, BTreeSet<String>> {
    std::fs::read(file)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn write_owners(file: &Path, owners: &HashMap<String, BTreeSet<String>>) {
    if let (Some(parent), Ok(json)) = (file.parent(), serde_json::to_vec(owners)) {
        let _ = std::fs::create_dir_all(parent);
        let _ = crate::filesystem::atomic_write(file, &json);
    }
}

fn folder_bytes(dir: &Path) -> u64 {
    std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .filter_map(|entry| {
                    let metadata = entry.metadata().ok()?;

                    (metadata.is_file() && entry.file_name().to_string_lossy().ends_with(".wav"))
                        .then(|| allocated_len(&entry.path(), &metadata))
                })
                .sum()
        })
        .unwrap_or(0)
}
