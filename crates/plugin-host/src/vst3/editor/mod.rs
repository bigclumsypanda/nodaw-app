use vst3::ComPtr;
use vst3::Steinberg::IPlugView;

#[cfg(any(target_os = "linux", target_os = "macos", windows))]
mod embedded;
#[cfg(target_os = "linux")]
mod run_loop;

pub enum EditorEvent {
    Open,
    Closed,
}

#[cfg_attr(
    not(any(target_os = "linux", target_os = "macos", windows)),
    allow(dead_code)
)]
pub struct Editor {
    view: ComPtr<IPlugView>,
    #[cfg(any(target_os = "linux", target_os = "macos", windows))]
    attached: embedded::Attached,
}

#[cfg(any(target_os = "linux", target_os = "macos", windows))]
pub use embedded::{close, open, service};

#[cfg(windows)]
pub use embedded::warm_up;

#[cfg(not(windows))]
pub fn warm_up(
    _controller: &ComPtr<vst3::Steinberg::Vst::IEditController>,
    _settle: std::time::Duration,
) {
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
pub fn open(
    _controller: &ComPtr<vst3::Steinberg::Vst::IEditController>,
    _title: &str,
) -> Result<Editor, String> {
    Err(
        "VST3 editors open on Linux, macOS and Windows only; use the plugin's parameters in the Sound drawer"
            .into(),
    )
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
pub fn close(editor: Editor) {
    drop(editor);
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
pub fn service(_editor: &mut Editor) -> EditorEvent {
    EditorEvent::Open
}
