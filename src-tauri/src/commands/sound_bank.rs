use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::State;

use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

const MAX_FILE_BYTES: u64 = 64 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedSoundBank {
    pub name: String,
    pub base64: String,
}

#[tauri::command(rename = "sounds.pick_sysex")]
pub async fn sounds_pick_sysex(
    guard: State<'_, Mutex<PathGuard>>,
) -> Result<Option<PickedSoundBank>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Import a six-operator SysEx bank")
        .add_filter("SysEx", &["syx", "SYX"])
        .pick_file()
        .await;

    let Some(file) = picked else {
        return Ok(None);
    };

    let path: PathBuf = {
        let mut guard = guard
            .lock()
            .map_err(|_| CommandError::service("path guard lock is poisoned"))?;

        guard.register_user_selected_file(file.path().to_path_buf())?
    };

    tauri::async_runtime::spawn_blocking(move || read(&path))
        .await
        .map_err(|error| CommandError::service(format!("SysEx import failed: {error}")))?
        .map(Some)
        .map_err(CommandError::service)
}

fn read(path: &std::path::Path) -> Result<PickedSoundBank, String> {
    use base64::Engine as _;

    let size = std::fs::metadata(path)
        .map_err(|error| error.to_string())?
        .len();

    if size > MAX_FILE_BYTES {
        return Err(format!(
            "the file is larger than {} KiB; a six-operator bank is 4104 bytes",
            MAX_FILE_BYTES / 1024
        ));
    }

    let bytes = std::fs::read(path).map_err(|error| error.to_string())?;
    let name = path
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_default();

    Ok(PickedSoundBank {
        name,
        base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("nodaw-sound-bank-{tag}-{}", std::process::id()));

        std::fs::create_dir_all(&dir).expect("scratch dir");

        dir
    }

    #[test]
    fn a_bank_file_comes_back_named_and_encoded() {
        use base64::Engine as _;

        let dir = scratch("named");
        let path = dir.join("my bank.syx");

        std::fs::write(&path, [0xf0, 0x43, 0x00, 0xf7]).expect("write");

        let picked = read(&path).expect("read");

        std::fs::remove_dir_all(&dir).ok();

        assert_eq!(picked.name, "my bank");
        assert_eq!(
            base64::engine::general_purpose::STANDARD
                .decode(picked.base64)
                .expect("decode"),
            vec![0xf0, 0x43, 0x00, 0xf7]
        );
    }

    #[test]
    fn an_oversized_file_is_refused() {
        let dir = scratch("oversized");
        let path = dir.join("huge.syx");

        std::fs::write(&path, vec![0u8; MAX_FILE_BYTES as usize + 1]).expect("write");

        let refused = read(&path).is_err();

        std::fs::remove_dir_all(&dir).ok();
        assert!(refused);
    }
}
