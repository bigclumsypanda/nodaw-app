use std::path::Path;

use nodaw_plugin_ipc::timeouts::is_yabridge;

pub const ENABLED: bool = cfg!(feature = "windows-plugin-bridge");

pub fn allowed(file: &Path) -> bool {
    ENABLED || !is_yabridge(file)
}

pub fn check(file: &Path) -> Result<(), String> {
    if allowed(file) {
        Ok(())
    } else {
        Err("Windows plugins through yabridge are paused in this build of NoDAW".into())
    }
}

#[cfg(all(test, not(feature = "windows-plugin-bridge")))]
mod tests {
    use super::*;

    #[test]
    fn a_paused_bridge_refuses_yabridge_plugins_and_keeps_native_ones() {
        let root = tempfile::tempdir().expect("temp");
        let bridged = root.path().join(".vst3/yabridge/Synth.vst3");
        let native = root.path().join(".vst3/Synth.vst3");

        assert!(!allowed(&bridged));
        assert!(check(&bridged).is_err());
        assert!(allowed(&native));
        assert!(check(&native).is_ok());
    }
}
