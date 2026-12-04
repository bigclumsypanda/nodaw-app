use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime};

const CHAINLOADER_MAX_BYTES: u64 = 4 << 20;
const STATE_PER_MIB: Duration = Duration::from_secs(2);
const STATE_MAX: Duration = Duration::from_secs(120);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Timeouts {
    pub load: Duration,
    pub scan: Duration,
    pub command: Duration,
    scale: u32,
}

impl Timeouts {
    pub const NATIVE: Timeouts = Timeouts {
        load: Duration::from_secs(30),
        scan: Duration::from_secs(30),
        command: Duration::from_secs(10),
        scale: 1,
    };

    pub const WINDOWS_BRIDGE: Timeouts = Timeouts {
        load: Duration::from_secs(120),
        scan: Duration::from_secs(90),
        command: Duration::from_secs(30),
        scale: 4,
    };

    pub fn for_file(file: &Path) -> Self {
        if is_yabridge(file) {
            Self::WINDOWS_BRIDGE
        } else {
            Self::NATIVE
        }
    }

    pub fn state(&self, bytes: usize) -> Duration {
        let mib = u32::try_from(bytes.div_ceil(1 << 20)).unwrap_or(u32::MAX);

        (self.command + STATE_PER_MIB.saturating_mul(mib).saturating_mul(self.scale)).min(STATE_MAX)
    }

    pub fn state_of(&self, bytes: usize, heavy: bool) -> Duration {
        if heavy {
            STATE_MAX
        } else {
            self.state(bytes)
        }
    }
}

type BinaryKey = (PathBuf, u64, Option<SystemTime>);

pub fn is_yabridge(file: &Path) -> bool {
    let plugin_folders = [".vst3", ".clap", ".vst"];

    if file.ancestors().skip(1).any(|folder| {
        folder.file_name().is_some_and(|name| name == "yabridge")
            && folder
                .parent()
                .and_then(Path::file_name)
                .is_some_and(|parent| plugin_folders.iter().any(|known| parent == *known))
    }) {
        return true;
    }

    let Some(binary) = binary(file) else {
        return false;
    };
    let key = std::fs::symlink_metadata(&binary)
        .ok()
        .map(|metadata| (binary.clone(), metadata.len(), metadata.modified().ok()));
    let Some(key) = key else {
        return false;
    };
    static KNOWN: OnceLock<Mutex<HashMap<BinaryKey, bool>>> = OnceLock::new();
    let known = KNOWN.get_or_init(Default::default);

    if let Some(answer) = known.lock().expect("yabridge cache").get(&key) {
        return *answer;
    }

    let answer = is_chainloader(&binary);
    let mut known = known.lock().expect("yabridge cache");

    if known.len() >= 4_096 {
        known.clear();
    }

    known.insert(key, answer);

    answer
}

fn binary(file: &Path) -> Option<PathBuf> {
    if !file.is_dir() {
        return Some(file.to_path_buf());
    }

    let folder = file.join("Contents").join("x86_64-linux");

    std::fs::read_dir(folder)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .find(|path| path.extension().is_some_and(|extension| extension == "so"))
}

fn is_chainloader(binary: &Path) -> bool {
    if std::fs::read_link(binary).is_ok_and(|target| target.to_string_lossy().contains("yabridge"))
    {
        return true;
    }

    let Ok(file) = std::fs::File::open(binary) else {
        return false;
    };

    if file
        .metadata()
        .map_or(true, |metadata| metadata.len() > CHAINLOADER_MAX_BYTES)
    {
        return false;
    }

    let mut bytes = Vec::new();

    file.take(CHAINLOADER_MAX_BYTES)
        .read_to_end(&mut bytes)
        .is_ok()
        && [b"yabridge_version".as_slice(), b"libyabridge-"]
            .iter()
            .any(|marker| bytes.windows(marker.len()).any(|window| window == *marker))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let path =
            std::env::temp_dir().join(format!("nodaw-timeouts-{name}-{}", std::process::id()));

        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).expect("folder");

        path
    }

    #[test]
    fn yabridge_plugins_are_known_by_folder_or_chainloader() {
        let root = folder("detect");
        let bundle = root.join(".vst3").join("yabridge").join("Synth.vst3");
        let linux = bundle.join("Contents").join("x86_64-linux");

        std::fs::create_dir_all(&linux).expect("bundle");
        std::fs::write(linux.join("Synth.so"), b"\x7fELF").expect("binary");

        let moved = root.join("elsewhere").join("Moved.clap");

        std::fs::create_dir_all(moved.parent().expect("parent")).expect("folder");
        std::fs::write(&moved, b"\x7fELF...libyabridge-chainloader-clap.so...").expect("binary");

        let native = root.join("elsewhere").join("Native.clap");

        std::fs::write(&native, b"\x7fELF plain plugin").expect("binary");

        let checkout = root.join("yabridge").join("build").join("Native.clap");

        std::fs::create_dir_all(checkout.parent().expect("parent")).expect("folder");
        std::fs::write(&checkout, b"\x7fELF plain plugin").expect("binary");

        assert!(is_yabridge(&bundle));
        assert!(is_yabridge(&moved));
        assert!(!is_yabridge(&native));
        assert!(!is_yabridge(&checkout));
        assert_eq!(Timeouts::for_file(&bundle), Timeouts::WINDOWS_BRIDGE);
        assert_eq!(Timeouts::for_file(&native), Timeouts::NATIVE);

        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn state_restores_get_time_by_size_within_a_bound() {
        let native = Timeouts::NATIVE;

        assert_eq!(native.state(0), native.command);
        assert_eq!(native.state(3 << 20), Duration::from_secs(16));
        assert_eq!(
            Timeouts::WINDOWS_BRIDGE.state(3 << 20),
            Duration::from_secs(54)
        );
        assert_eq!(native.state(1 << 30), STATE_MAX);
        assert_eq!(native.state_of(4_096, true), STATE_MAX);
    }
}
