use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};

use nodaw_dsp::sampler::wav::SampleData;

use crate::filesystem::sparse::{allocated_len, SparseWriter};

pub const MAX_STEM_FRAMES: u64 = 48_000 * (30 * 60 + 10);
const BUDGET_FRAMES: u64 = 48_000 * 60 * 120;

static TEMPORARY: AtomicU64 = AtomicU64::new(0);

pub struct FrozenStore {
    dir: PathBuf,
    prefix: &'static str,
    loaded: Mutex<HashMap<String, Weak<SampleData>>>,
}

impl FrozenStore {
    pub fn new(cache_dir: &Path) -> Self {
        Self {
            dir: cache_dir.join("frozen"),
            prefix: "@frozen/",
            loaded: Mutex::new(HashMap::new()),
        }
    }

    pub fn at(dir: PathBuf, prefix: &'static str) -> Self {
        Self {
            dir,
            prefix,
            loaded: Mutex::new(HashMap::new()),
        }
    }

    pub fn hash_of<'a>(&self, path: &'a str) -> Option<&'a str> {
        parse(path, self.prefix)
    }

    pub fn takes(cache_dir: &Path) -> Self {
        Self {
            dir: cache_dir.join("takes"),
            prefix: "@takes/",
            loaded: Mutex::new(HashMap::new()),
        }
    }

    pub fn path_of(&self, hash: &str) -> String {
        format!("{}{hash}.wav", self.prefix)
    }

    pub fn engine_path(hash: &str) -> String {
        format!("@frozen/{hash}.wav")
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn file(&self, hash: &str) -> PathBuf {
        self.dir.join(format!("{hash}.wav"))
    }

    pub fn verify(&self, hash: &str) -> Option<u64> {
        let file = self.file(hash);
        let frames = check(&file);

        if frames.is_none() && file.exists() {
            let _ = std::fs::remove_file(&file);
        }

        frames
    }

    pub fn adopt(&self, hash: &str, source: &Path) -> Result<u64, String> {
        check(source).ok_or("the prepared stem is missing or damaged")?;
        std::fs::create_dir_all(&self.dir).map_err(|error| error.to_string())?;

        let temporary = self.dir.join(format!(
            ".{hash}.{}-{}.tmp",
            std::process::id(),
            TEMPORARY.fetch_add(1, Ordering::Relaxed)
        ));
        let copied = std::fs::copy(source, &temporary)
            .and_then(|_| std::fs::rename(&temporary, self.file(hash)));

        if let Err(error) = copied {
            let _ = std::fs::remove_file(&temporary);

            return Err(error.to_string());
        }

        self.verify(hash)
            .ok_or_else(|| "the copied stem is damaged".into())
    }

    pub fn writer(&self, hash: &str) -> Result<StemWriter, String> {
        std::fs::create_dir_all(&self.dir).map_err(|error| error.to_string())?;

        let temporary = self.dir.join(format!(
            ".{hash}.{}-{}.tmp",
            std::process::id(),
            TEMPORARY.fetch_add(1, Ordering::Relaxed)
        ));
        let file = std::fs::File::create(&temporary).map_err(|error| error.to_string())?;
        let spec = hound::WavSpec {
            channels: 2,
            sample_rate: 48_000,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        };
        let sparse = SparseWriter::new(file).map_err(|error| error.to_string())?;
        let writer = hound::WavWriter::new(sparse, spec).map_err(|error| error.to_string())?;

        Ok(StemWriter {
            writer: Some(writer),
            temporary,
            target: self.file(hash),
            frames: 0,
        })
    }

    pub fn load(&self, path: &str) -> Result<Arc<SampleData>, String> {
        let hash = parse(path, self.prefix)
            .ok_or_else(|| format!("`{path}` is not a {}… path", self.prefix))?;
        let mut loaded = self.loaded.lock().expect("frozen stems");

        loaded.retain(|_, stem| stem.strong_count() > 0);

        if let Some(stem) = loaded.get(hash).and_then(Weak::upgrade) {
            return Ok(stem);
        }

        let frames = self.verify(hash).ok_or_else(|| {
            if self.prefix == "@takes/" {
                format!("prepared clip {hash} is missing or damaged; it is prepared again")
            } else {
                format!("frozen stem {hash} is missing or damaged; freeze the track again")
            }
        })?;
        let held: u64 = loaded
            .values()
            .filter_map(Weak::upgrade)
            .map(|stem| stem.frames as u64)
            .sum();

        if held + frames > BUDGET_FRAMES {
            return Err(format!(
                "frozen stems would hold more than {} minutes of audio",
                BUDGET_FRAMES / 48_000 / 60
            ));
        }

        let stem = Arc::new(decode(&self.file(hash))?);

        loaded.insert(hash.to_string(), Arc::downgrade(&stem));

        Ok(stem)
    }

    pub fn touch(&self, hash: &str) {
        let _ = std::fs::File::options()
            .append(true)
            .open(self.file(hash))
            .and_then(|file| file.set_modified(std::time::SystemTime::now()));
    }

    pub fn prune(&self, budget: u64) -> u64 {
        self.prune_keeping(budget, &[])
    }

    pub fn prune_keeping(&self, budget: u64, kept: &[String]) -> u64 {
        let held: Vec<String> = self
            .loaded
            .lock()
            .expect("frozen stems")
            .iter()
            .filter(|(_, stem)| stem.strong_count() > 0)
            .map(|(hash, _)| hash)
            .chain(kept)
            .map(|hash| format!("{hash}.wav"))
            .collect();
        let Ok(entries) = std::fs::read_dir(&self.dir) else {
            return 0;
        };
        let mut total = 0;
        let mut files: Vec<(std::time::SystemTime, u64, PathBuf)> = Vec::new();

        for entry in entries.filter_map(Result::ok) {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            let Ok(metadata) = entry.metadata() else {
                continue;
            };

            if !name.ends_with(".wav") {
                continue;
            }

            let size = allocated_len(&entry.path(), &metadata);

            total += size;

            if let (false, Ok(modified)) =
                (held.iter().any(|kept| *kept == name), metadata.modified())
            {
                files.push((modified, size, entry.path()));
            }
        }

        let mut freed = 0;

        files.sort();

        for (_, size, path) in files {
            if total <= budget {
                break;
            }

            if std::fs::remove_file(&path).is_ok() {
                total -= size;
                freed += size;
            }
        }

        freed
    }

    #[cfg(test)]
    pub fn held(&self) -> usize {
        self.loaded
            .lock()
            .expect("frozen stems")
            .values()
            .filter(|stem| stem.strong_count() > 0)
            .count()
    }
}

pub struct StemWriter {
    writer: Option<hound::WavWriter<SparseWriter>>,
    temporary: PathBuf,
    target: PathBuf,
    frames: u64,
}

impl StemWriter {
    pub fn write(&mut self, interleaved: &[f32]) -> Result<(), String> {
        let writer = self.writer.as_mut().ok_or("the stem is already written")?;

        for sample in interleaved {
            writer
                .write_sample(*sample)
                .map_err(|error| error.to_string())?;
        }

        self.frames += (interleaved.len() / 2) as u64;

        Ok(())
    }

    pub fn frames(&self) -> u64 {
        self.frames
    }

    pub fn commit(mut self) -> Result<u64, String> {
        let writer = self.writer.take().ok_or("the stem is already written")?;

        writer.finalize().map_err(|error| error.to_string())?;
        // Opened for writing: Windows flushes only a handle with write access.
        std::fs::File::options()
            .write(true)
            .open(&self.temporary)
            .and_then(|file| file.sync_all())
            .map_err(|error| error.to_string())?;

        if let Err(error) = std::fs::rename(&self.temporary, &self.target) {
            let _ = std::fs::remove_file(&self.temporary);

            return Err(error.to_string());
        }

        Ok(self.frames)
    }
}

impl Drop for StemWriter {
    fn drop(&mut self) {
        drop(self.writer.take());
        let _ = std::fs::remove_file(&self.temporary);
    }
}

// `<prefix><64 hex>.wav` → the hash; anything else (traversal included) is refused.
fn parse<'a>(path: &'a str, prefix: &str) -> Option<&'a str> {
    let hash = path.strip_prefix(prefix)?.strip_suffix(".wav")?;

    (hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit())).then_some(hash)
}

fn check(file: &Path) -> Option<u64> {
    let mut reader = hound::WavReader::open(file).ok()?;
    let spec = reader.spec();
    let frames = u64::from(reader.duration());

    if spec.channels != 2
        || spec.sample_rate != 48_000
        || spec.sample_format != hound::SampleFormat::Float
        || spec.bits_per_sample != 32
        || frames > MAX_STEM_FRAMES
    {
        return None;
    }

    if frames == 0 {
        return Some(0);
    }

    reader.seek(u32::try_from(frames - 1).ok()?).ok()?;

    let last: Result<Vec<f32>, _> = reader.samples::<f32>().take(2).collect();

    (last.ok()?.len() == 2).then_some(frames)
}

fn decode(file: &Path) -> Result<SampleData, String> {
    let reader = hound::WavReader::open(file).map_err(|error| error.to_string())?;
    let data: Vec<f32> = reader
        .into_samples::<f32>()
        .collect::<Result<_, _>>()
        .map_err(|error| error.to_string())?;

    Ok(SampleData {
        channels: 2,
        frames: data.len() / 2,
        data,
    })
}

impl crate::persistence::project_store::FrozenStems for FrozenStore {
    fn flac(&self, hash: &str) -> Result<Vec<u8>, String> {
        if self.verify(hash).is_none() {
            return Err(format!(
                "frozen stem {hash} is not in this computer's cache; freeze the track again"
            ));
        }

        let samples = decode(&self.file(hash))?.data;

        crate::commands::format_export::AudioFormat::Flac.encode(&samples, 48_000, None, None)
    }

    fn import(&self, hash: &str, flac: &[u8], frames: u64) -> Result<(), String> {
        if self.verify(hash) == Some(frames) {
            return Ok(());
        }

        let mismatch =
            || format!("frozen stem {hash} is not a 48 kHz stereo stem of {frames} frames");
        let mut reader = claxon::FlacReader::new(std::io::Cursor::new(flac))
            .map_err(|error| error.to_string())?;
        let info = reader.streaminfo();

        if info.channels != 2
            || info.sample_rate != 48_000
            || !(4..=32).contains(&info.bits_per_sample)
            || info.samples.is_some_and(|count| count != frames)
            || frames > MAX_STEM_FRAMES
        {
            return Err(mismatch());
        }

        let scale = 1.0 / (1u64 << (info.bits_per_sample - 1)) as f32;
        let limit = frames * 2;
        let mut decoded = 0u64;
        let mut writer = self.writer(hash)?;
        let mut block = Vec::with_capacity(8_192);

        for sample in reader.samples() {
            decoded += 1;

            if decoded > limit {
                return Err(mismatch());
            }

            block.push(sample.map_err(|error| error.to_string())? as f32 * scale);

            if block.len() == 8_192 {
                writer.write(&block)?;
                block.clear();
            }
        }

        writer.write(&block)?;

        if decoded != limit || writer.frames() != frames {
            return Err(mismatch());
        }

        writer.commit()?;

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prune_drops_the_least_recently_used_files_but_not_a_played_one() {
        let cache = std::env::temp_dir().join(format!("nodaw-prune-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&cache);
        let store = FrozenStore::takes(&cache);
        let hashes: Vec<String> = ["a", "b", "c"].iter().map(|hex| hex.repeat(64)).collect();

        for hash in &hashes {
            let mut writer = store.writer(hash).unwrap();

            writer.write(&[0.25; 2_000]).unwrap();
            writer.commit().unwrap();
        }

        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(3_600);

        for (age, hash) in hashes.iter().enumerate() {
            std::fs::File::options()
                .append(true)
                .open(store.file(hash))
                .unwrap()
                .set_modified(old + std::time::Duration::from_secs(age as u64))
                .unwrap();
        }

        let played = store.load(&store.path_of(&hashes[0])).unwrap();
        let size = std::fs::metadata(store.file(&hashes[0])).unwrap().len();

        store.touch(&hashes[2]);
        assert!(store.prune(size) > 0);
        assert!(store.file(&hashes[0]).exists(), "played");
        assert!(!store.file(&hashes[1]).exists(), "least recently used");
        assert!(!store.file(&hashes[2]).exists(), "over the budget");

        drop(played);
        assert!(store.prune(0) > 0);
        assert!(!store.file(&hashes[0]).exists());
        std::fs::remove_dir_all(&cache).unwrap();
    }

    #[test]
    fn a_freeze_keeps_a_copy_of_a_complete_prepared_stem_and_refuses_a_damaged_one() {
        let folder = tempfile::tempdir().unwrap();
        let prepared = FrozenStore::at(folder.path().join("bounced"), "@bounced/");
        let frozen = FrozenStore::new(folder.path());
        let key = "d".repeat(64);
        let hash = "e".repeat(64);
        let mut writer = prepared.writer(&key).unwrap();

        writer.write(&[0.5; 4_000]).unwrap();
        writer.commit().unwrap();

        assert_eq!(frozen.adopt(&hash, &prepared.file(&key)), Ok(2_000));
        assert_eq!(frozen.verify(&hash), Some(2_000));

        std::fs::write(prepared.file(&key), b"RIFF").unwrap();
        assert!(frozen.adopt(&"f".repeat(64), &prepared.file(&key)).is_err());
        assert_eq!(frozen.verify(&"f".repeat(64)), None);
    }

    #[test]
    fn cleanup_survives_a_commit_that_has_taken_its_writer() {
        let dir = std::env::temp_dir().join(format!(
            "nodaw-frozen-cleanup-{}-{}",
            std::process::id(),
            TEMPORARY.fetch_add(1, Ordering::Relaxed),
        ));
        let store = FrozenStore::new(&dir);
        let mut pending = store.writer(&"a".repeat(64)).expect("writer");

        pending.write(&[0.25, 0.25]).expect("sample");
        pending
            .writer
            .take()
            .expect("writer")
            .finalize()
            .expect("finalize");
        let temporary = pending.temporary.clone();
        assert!(temporary.exists());
        drop(pending);
        assert!(
            !temporary.exists(),
            "cleanup is independent of the writer option"
        );
        let _ = std::fs::remove_dir_all(dir);
    }

    fn flac_without_total(frames: usize) -> Vec<u8> {
        let samples: Vec<f32> = (0..frames * 2)
            .map(|index| (index % 7) as f32 / 16.0)
            .collect();
        let mut bytes = crate::commands::format_export::AudioFormat::Flac
            .encode(&samples, 48_000, None, None)
            .expect("flac");

        bytes[8 + 13] &= 0xf0;
        bytes[8 + 14..8 + 18].fill(0);

        bytes
    }

    #[test]
    fn an_embedded_stem_is_cached_only_at_its_declared_length() {
        use crate::persistence::project_store::FrozenStems;

        let dir = std::env::temp_dir().join(format!(
            "nodaw-frozen-import-{}-{}",
            std::process::id(),
            TEMPORARY.fetch_add(1, Ordering::Relaxed),
        ));
        let store = FrozenStore::new(&dir);
        let hash = "b".repeat(64);
        let flac = flac_without_total(100);

        for declared in [200, 50] {
            assert!(
                store.import(&hash, &flac, declared).is_err(),
                "declared {declared}"
            );
            assert!(
                !store.file(&hash).exists(),
                "no cache entry after a refused import"
            );
        }

        store.import(&hash, &flac, 100).expect("matching length");
        assert_eq!(store.verify(&hash), Some(100));

        store
            .import(&hash, &flac_without_total(120), 120)
            .expect("replaced");
        assert_eq!(store.verify(&hash), Some(120));
        let _ = std::fs::remove_dir_all(dir);
    }
}
