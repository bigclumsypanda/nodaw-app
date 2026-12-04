// Windows: plugin threads may outlive `deinit`, and `FreeLibrary` unmaps their code, crashing the helper; keep libraries mapped.

use std::path::Path;

#[cfg(windows)]
pub fn pin(path: &Path) {
    use std::os::windows::ffi::OsStrExt as _;
    use windows_sys::Win32::System::LibraryLoader::{
        GetModuleHandleExW, GET_MODULE_HANDLE_EX_FLAG_PIN,
    };

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let mut module = std::ptr::null_mut();

    // SAFETY: the name is NUL-terminated; a module not loaded under it only
    // makes the call fail, and pinning changes no state the helper reads.
    unsafe {
        GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_PIN, wide.as_ptr(), &mut module);
    }
}

#[cfg(not(windows))]
pub fn pin(_path: &Path) {}
