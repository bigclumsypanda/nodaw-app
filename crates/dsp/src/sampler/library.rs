use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use super::cache::MAX_DECODED_FRAMES;
use super::sfz::{validate_sample_path, MAX_SFZ_BYTES};
use super::wav::{decode_wav_bytes, SampleData};

pub struct PackFileLibrary;

#[derive(Default)]
struct Files {
    sfz: HashMap<String, Arc<str>>,
    samples: HashMap<String, Arc<SampleData>>,
}

impl PackFileLibrary {
    pub fn register(path: &str, bytes: &[u8]) -> Result<(), String> {
        validate_sample_path(path)?;

        let lower = path.to_ascii_lowercase();

        if lower.ends_with(".sfz") {
            return Self::register_sfz(path, bytes);
        }

        if lower.ends_with(".wav") {
            return Self::register_sample(path, bytes);
        }

        Err(format!("`{path}` is neither an SFZ nor a WAV file"))
    }

    pub fn unregister(path: &str) -> bool {
        let mut files = Self::files().lock().expect("pack file library");
        let sample = files.samples.remove(path).is_some();
        let sfz = files.sfz.remove(path).is_some();

        sample || sfz
    }

    pub fn is_registered(path: &str) -> bool {
        let files = Self::files().lock().expect("pack file library");

        files.sfz.contains_key(path) || files.samples.contains_key(path)
    }

    pub fn sfz(path: &str) -> Option<Arc<str>> {
        Self::files()
            .lock()
            .expect("pack file library")
            .sfz
            .get(path)
            .cloned()
    }

    pub fn sample(path: &str) -> Option<Arc<SampleData>> {
        Self::files()
            .lock()
            .expect("pack file library")
            .samples
            .get(path)
            .cloned()
    }

    fn register_sfz(path: &str, bytes: &[u8]) -> Result<(), String> {
        if bytes.len() > MAX_SFZ_BYTES {
            return Err(format!("sfz `{path}` is larger than {MAX_SFZ_BYTES} bytes"));
        }

        let text = std::str::from_utf8(bytes).map_err(|_| format!("sfz `{path}` is not UTF-8"))?;

        Self::files()
            .lock()
            .expect("pack file library")
            .sfz
            .insert(path.to_owned(), Arc::from(text));

        Ok(())
    }

    fn register_sample(path: &str, bytes: &[u8]) -> Result<(), String> {
        let data = Arc::new(decode_wav_bytes(bytes, path, 48_000)?);
        let mut files = Self::files().lock().expect("pack file library");
        let others: usize = files
            .samples
            .iter()
            .filter(|(key, _)| key.as_str() != path)
            .map(|(_, sample)| sample.frames)
            .sum();

        if others.saturating_add(data.frames) > MAX_DECODED_FRAMES {
            return Err(format!(
                "registered samples exceed the decoded budget at `{path}`"
            ));
        }

        files.samples.insert(path.to_owned(), data);

        Ok(())
    }

    fn files() -> &'static Mutex<Files> {
        static FILES: OnceLock<Mutex<Files>> = OnceLock::new();

        FILES.get_or_init(|| Mutex::new(Files::default()))
    }
}

pub fn registered_sample_path(sfz_path: &str, sample: &str) -> Result<String, String> {
    validate_sample_path(sample)?;

    let folder = sfz_path
        .rsplit_once('/')
        .map(|(folder, _)| folder)
        .unwrap_or("");
    let joined = if folder.is_empty() {
        sample.to_owned()
    } else {
        format!("{folder}/{sample}")
    };

    validate_sample_path(&joined)?;

    Ok(joined.replace("/./", "/"))
}
