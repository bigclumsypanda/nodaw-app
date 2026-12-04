// NTFS leaves ranges unallocated only in a file marked sparse; FAT32/exFAT refuse the mark. Checked on Windows only.

use std::fs::{File, Metadata};
use std::io;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::io::AsRawHandle;
use std::path::Path;

use windows_sys::Win32::Storage::FileSystem::{GetCompressedFileSizeW, INVALID_FILE_SIZE};
use windows_sys::Win32::System::Ioctl::FSCTL_SET_SPARSE;
use windows_sys::Win32::System::IO::DeviceIoControl;

pub fn mark_sparse(file: &File) -> io::Result<()> {
    let mut returned = 0u32;

    // SAFETY: the handle is the open file's; no input or output buffer is passed.
    unsafe {
        DeviceIoControl(
            file.as_raw_handle(),
            FSCTL_SET_SPARSE,
            std::ptr::null(),
            0,
            std::ptr::null_mut(),
            0,
            &mut returned,
            std::ptr::null_mut(),
        );
    }

    Ok(())
}

pub fn allocated_len(path: &Path, metadata: &Metadata) -> u64 {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut high = 0u32;
    // SAFETY: `wide` is a NUL-terminated path; `high` receives the upper half.
    let low = unsafe { GetCompressedFileSizeW(wide.as_ptr(), &mut high) };

    if low == INVALID_FILE_SIZE && io::Error::last_os_error().raw_os_error() != Some(0) {
        return metadata.len();
    }

    (u64::from(high) << 32) | u64::from(low)
}
