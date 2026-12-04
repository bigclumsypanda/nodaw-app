use std::path::PathBuf;
use std::sync::OnceLock;

use crate::pack::{
    KIND_LYRICS, KIND_MUSIC_ANALYSIS, KIND_PERCEPTION, KIND_SFX_GENERATOR, KIND_VOCAL_SEPARATION,
};

pub const ONNX_RUNTIME: &str = "onnxruntime";
pub const WHISPER: &str = "whisper";
pub const SA3: &str = "sa3";
pub const LAME: &str = "lame";
pub const RUNTIMES: [&str; 3] = [ONNX_RUNTIME, WHISPER, SA3];
const DIR_OVERRIDE: &str = "NODAW_RUNTIME_DIR";

static DIR: OnceLock<PathBuf> = OnceLock::new();

pub fn set_dir(dir: PathBuf) {
    let _ = DIR.set(dir);
}

pub fn of_kind(kind: &str) -> Option<&'static str> {
    match kind {
        KIND_PERCEPTION | KIND_MUSIC_ANALYSIS | KIND_VOCAL_SEPARATION => Some(ONNX_RUNTIME),
        KIND_LYRICS => Some(WHISPER),
        KIND_SFX_GENERATOR => Some(SA3),
        _ => None,
    }
}

pub fn file_name(id: &str) -> Option<&'static str> {
    let windows = cfg!(target_os = "windows");
    let macos = cfg!(target_os = "macos");

    Some(match id {
        ONNX_RUNTIME if windows => "onnxruntime.dll",
        ONNX_RUNTIME if macos => "libonnxruntime.dylib",
        ONNX_RUNTIME => "libonnxruntime.so",
        WHISPER if windows => "nodaw_whisper.dll",
        WHISPER if macos => "libnodaw_whisper.dylib",
        WHISPER => "libnodaw_whisper.so",
        SA3 if windows => "sa3.dll",
        SA3 if macos => "libsa3.dylib",
        SA3 => "libsa3.so",
        LAME if windows => "libmp3lame.dll",
        LAME if macos => "libmp3lame.dylib",
        LAME => "libmp3lame.so",
        _ => return None,
    })
}

pub fn path(id: &str) -> Result<PathBuf, String> {
    let name = file_name(id).ok_or_else(|| format!("unknown model runtime `{id}`"))?;
    let path = dir().join(name);

    if path.is_file() {
        Ok(path)
    } else {
        Err(format!(
            "the {id} runtime is not available on this computer"
        ))
    }
}

pub fn available(id: &str) -> bool {
    path(id).is_ok()
}

pub fn model_kinds() -> Vec<&'static str> {
    [
        KIND_PERCEPTION,
        KIND_MUSIC_ANALYSIS,
        KIND_VOCAL_SEPARATION,
        KIND_LYRICS,
        KIND_SFX_GENERATOR,
    ]
    .into_iter()
    .filter(|kind| of_kind(kind).is_some_and(available))
    .collect()
}

fn dir() -> PathBuf {
    if let Some(dir) = DIR.get() {
        return dir.clone();
    }

    std::env::var_os(DIR_OVERRIDE).map_or_else(
        || {
            PathBuf::from(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../src-tauri/runtimes"
            ))
        },
        PathBuf::from,
    )
}
