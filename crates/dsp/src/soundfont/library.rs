use std::collections::HashMap;
use std::io::{BufReader, Cursor, Read};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError, Weak};
use std::time::SystemTime;

use rustysynth::SoundFont;

use crate::sampler::pack_files::verified_pack_file;
use crate::sampler::sfz::validate_sample_path;

pub const MAX_SOUNDFONT_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Clone, Debug, Eq, Hash, PartialEq)]
struct FileKey {
    path: PathBuf,
    len: u64,
    modified: Option<SystemTime>,
}

#[derive(Default)]
struct Banks {
    registered: HashMap<String, Arc<SoundFont>>,
    loaded: HashMap<FileKey, Weak<SoundFont>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SoundFontPreset {
    pub name: String,
    pub bank: u16,
    pub program: u8,
}

pub struct SoundFontLibrary;

impl SoundFontLibrary {
    pub fn register(path: &str, bytes: &[u8]) -> Result<(), String> {
        validate_sample_path(path)?;

        if bytes.len() as u64 > MAX_SOUNDFONT_BYTES {
            return Err(format!("SoundFont `{path}` is larger than the 512 MiB cap"));
        }

        let bank = Arc::new(Self::parse(&mut Cursor::new(bytes))?);

        Self::banks().registered.insert(path.to_owned(), bank);

        Ok(())
    }

    pub fn is_registered(path: &str) -> bool {
        Self::banks().registered.contains_key(path)
    }

    pub fn resolve(path: &str, content_root: Option<&Path>) -> Result<Arc<SoundFont>, String> {
        validate_sample_path(path)?;

        if let Some(bank) = Self::banks().registered.get(path) {
            return Ok(Arc::clone(bank));
        }

        let Some(root) = content_root else {
            return Err(format!(
                "SoundFont `{path}` is not loaded and there is no content root to read it from"
            ));
        };

        let file = verified_pack_file(root, path, MAX_SOUNDFONT_BYTES)?;
        let metadata =
            std::fs::metadata(&file).map_err(|error| format!("cannot read `{path}`: {error}"))?;
        let key = FileKey {
            path: file.clone(),
            len: metadata.len(),
            modified: metadata.modified().ok(),
        };

        if let Some(bank) = Self::banks().loaded.get(&key).and_then(Weak::upgrade) {
            return Ok(bank);
        }

        let reader =
            std::fs::File::open(&file).map_err(|error| format!("cannot open `{path}`: {error}"))?;
        let bank = Arc::new(Self::parse(&mut BufReader::new(reader))?);
        let mut banks = Self::banks();

        banks.loaded.retain(|_, weak| weak.strong_count() > 0);
        banks.loaded.insert(key, Arc::downgrade(&bank));

        Ok(bank)
    }

    pub fn presets(file: &Path) -> Result<Vec<SoundFontPreset>, String> {
        let metadata = std::fs::metadata(file)
            .map_err(|error| format!("cannot read `{}`: {error}", file.display()))?;

        if metadata.len() > MAX_SOUNDFONT_BYTES {
            return Err(format!(
                "`{}` is larger than the {} MiB SoundFont cap",
                file.display(),
                MAX_SOUNDFONT_BYTES / (1024 * 1024)
            ));
        }

        let reader = std::fs::File::open(file)
            .map_err(|error| format!("cannot open `{}`: {error}", file.display()))?;
        let bank = Self::parse(&mut BufReader::new(reader))?;
        let mut presets: Vec<SoundFontPreset> = bank
            .get_presets()
            .iter()
            .filter_map(|preset| {
                Some(SoundFontPreset {
                    name: preset.get_name().trim().to_owned(),
                    bank: u16::try_from(preset.get_bank_number())
                        .ok()
                        .filter(|bank| *bank <= 128)?,
                    program: u8::try_from(preset.get_patch_number())
                        .ok()
                        .filter(|program| *program <= 127)?,
                })
            })
            .collect();

        presets.sort_by_key(|preset| (preset.bank, preset.program));
        presets.dedup_by_key(|preset| (preset.bank, preset.program));

        Ok(presets)
    }

    // Bank files are untrusted: a parser panic becomes an error instead of taking the engine thread down.
    fn parse<R: Read>(reader: &mut R) -> Result<SoundFont, String> {
        catch_unwind(AssertUnwindSafe(|| SoundFont::new(reader)))
            .map_err(|_| "the SoundFont parser rejected the file".to_string())?
            .map_err(|error| format!("invalid SoundFont: {error}"))
    }

    fn banks() -> MutexGuard<'static, Banks> {
        static BANKS: OnceLock<Mutex<Banks>> = OnceLock::new();

        BANKS
            .get_or_init(|| Mutex::new(Banks::default()))
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}
