// Adapter to the LAME 3.100 C API; LGPL code stays in a replaceable shared library, never statically linked.

use std::ffi::{c_int, c_void};
use std::path::PathBuf;

use libloading::Library;

const BUFFER_BYTES: usize = 32_768;
const MAX_MP3_BYTES: usize = 256 * 1024 * 1024;
type Handle = *mut c_void;
type SetInt = unsafe extern "C" fn(Handle, c_int) -> c_int;
type GetTag = unsafe extern "C" fn(Handle, *mut u8, usize) -> usize;

pub(super) struct Mp3Encoder {
    // Keep the library alive through Drop, including lame_close.
    _library: Library,
    handle: Handle,
    close: unsafe extern "C" fn(Handle) -> c_int,
    encode: unsafe extern "C" fn(Handle, *const f32, c_int, *mut u8, c_int) -> c_int,
    flush: unsafe extern "C" fn(Handle, *mut u8, c_int) -> c_int,
    tag: GetTag,
    buffer: Vec<u8>,
    output: Vec<u8>,
}

fn load_library() -> Result<Library, String> {
    #[cfg(target_os = "linux")]
    let names = ["libmp3lame.so.0", "libmp3lame.so"];
    #[cfg(target_os = "macos")]
    let names = ["libmp3lame.dylib"];
    #[cfg(target_os = "windows")]
    let names = ["libmp3lame.dll", "mp3lame.dll"];
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    let names = ["libmp3lame.so"];
    let mut candidates = Vec::new();

    if let Some(path) = std::env::var_os("NODAW_LAME_LIBRARY") {
        let path = PathBuf::from(path);
        if !path.is_absolute() {
            return Err("NODAW_LAME_LIBRARY must be an absolute library path".into());
        }
        candidates.push(path);
    } else {
        if let Ok(path) = nodaw_models::runtime::path(nodaw_models::runtime::LAME) {
            candidates.push(path);
        }
        if let Some(directory) = std::env::current_exe()
            .ok()
            .and_then(|path| path.parent().map(PathBuf::from))
        {
            candidates.extend(names.iter().map(|name| directory.join(name)));
        }
        #[cfg(target_os = "macos")]
        candidates.extend(
            [
                "/opt/homebrew/lib/libmp3lame.dylib",
                "/usr/local/lib/libmp3lame.dylib",
            ]
            .map(PathBuf::from),
        );
        candidates.extend(names.iter().map(PathBuf::from));
    }

    for candidate in candidates {
        // SAFETY: only an explicit native-host setting, the app's runtimes, its
        // directory or platform loader names are accepted, never a path from
        // an IPC request.
        if let Ok(library) = unsafe { Library::new(candidate) } {
            return Ok(library);
        }
    }

    Err("MP3 encoder unavailable: NoDAW's copy of LAME is missing; install the LAME shared library (Linux: libmp3lame0; macOS: brew install lame; Windows: libmp3lame.dll beside NoDAW), or set NODAW_LAME_LIBRARY to its absolute path".into())
}

impl Mp3Encoder {
    pub(super) fn new() -> Result<Self, String> {
        let library = load_library()?;
        // SAFETY: signatures match LAME 3.100 include/lame.h. All copied
        // function pointers are owned with the Library until lame_close.
        unsafe {
            let init = *library
                .get::<unsafe extern "C" fn() -> Handle>(b"lame_init\0")
                .map_err(|error| error.to_string())?;
            let close = *library
                .get(b"lame_close\0")
                .map_err(|error| error.to_string())?;
            let encode = *library
                .get(b"lame_encode_buffer_interleaved_ieee_float\0")
                .map_err(|error| error.to_string())?;
            let flush = *library
                .get(b"lame_encode_flush\0")
                .map_err(|error| error.to_string())?;
            let tag = *library
                .get(b"lame_get_lametag_frame\0")
                .map_err(|error| error.to_string())?;
            let handle = init();
            if handle.is_null() {
                return Err("LAME could not allocate an encoder".into());
            }
            let mut encoder = Self {
                _library: library,
                handle,
                close,
                encode,
                flush,
                tag,
                buffer: vec![0; BUFFER_BYTES],
                output: Vec::new(),
            };
            encoder.configure()?;
            Ok(encoder)
        }
    }

    fn configure(&mut self) -> Result<(), String> {
        // SAFETY: live handle and documented signatures.
        unsafe {
            for (symbol, value) in [
                (b"lame_set_num_channels\0".as_slice(), 2),
                (b"lame_set_in_samplerate\0".as_slice(), 48_000),
                (b"lame_set_out_samplerate\0".as_slice(), 48_000),
                (b"lame_set_brate\0".as_slice(), 320),
                (b"lame_set_quality\0".as_slice(), 2),
                (b"lame_set_bWriteVbrTag\0".as_slice(), 1),
            ] {
                let set = self
                    ._library
                    .get::<SetInt>(symbol)
                    .map_err(|error| error.to_string())?;
                if set(self.handle, value) < 0 {
                    return Err("LAME rejected the MP3 encoding settings".into());
                }
            }
            let automatic = self
                ._library
                .get::<unsafe extern "C" fn(Handle, c_int)>(b"lame_set_write_id3tag_automatic\0")
                .map_err(|error| error.to_string())?;
            automatic(self.handle, 0);
            let init_params = self
                ._library
                .get::<unsafe extern "C" fn(Handle) -> c_int>(b"lame_init_params\0")
                .map_err(|error| error.to_string())?;
            if init_params(self.handle) < 0 {
                return Err("LAME could not initialize MP3 encoding".into());
            }
        }
        Ok(())
    }

    pub(super) fn write(&mut self, samples: &[f32]) -> Result<(), String> {
        if !samples.len().is_multiple_of(2) || samples.iter().any(|sample| !sample.is_finite()) {
            return Err("MP3 input must be finite interleaved stereo".into());
        }
        for chunk in samples.chunks(8192 * 2) {
            // SAFETY: handle is live, slice has two samples per frame and the
            // allocated output buffer is larger than LAME's documented bound.
            let size = unsafe {
                (self.encode)(
                    self.handle,
                    chunk.as_ptr(),
                    (chunk.len() / 2) as c_int,
                    self.buffer.as_mut_ptr(),
                    self.buffer.len() as c_int,
                )
            };
            self.append(size)?;
        }
        Ok(())
    }

    fn append(&mut self, size: c_int) -> Result<(), String> {
        let size = usize::try_from(size).map_err(|_| format!("LAME encoding failed ({size})"))?;
        if size > self.buffer.len() || self.output.len().saturating_add(size) > MAX_MP3_BYTES {
            return Err("MP3 export exceeded the output size limit".into());
        }
        self.output.extend_from_slice(&self.buffer[..size]);
        Ok(())
    }

    pub(super) fn finish(mut self) -> Result<Vec<u8>, String> {
        // SAFETY: valid handle and a buffer larger than the 7200-byte flush bound.
        let size = unsafe {
            (self.flush)(
                self.handle,
                self.buffer.as_mut_ptr(),
                self.buffer.len() as c_int,
            )
        };
        self.append(size)?;
        let size = unsafe { (self.tag)(self.handle, self.buffer.as_mut_ptr(), self.buffer.len()) };
        if size == 0 || size > self.buffer.len() || size > self.output.len() {
            return Err("LAME could not finalize MP3 duration metadata".into());
        }
        self.output[..size].copy_from_slice(&self.buffer[..size]);
        Ok(std::mem::take(&mut self.output))
    }
}

impl Drop for Mp3Encoder {
    fn drop(&mut self) {
        // SAFETY: the library is still loaded; this exclusively owned handle
        // is closed once, including failed configuration/render paths.
        unsafe { (self.close)(self.handle) };
    }
}

#[cfg(test)]
mod tests {
    use super::Mp3Encoder;

    #[test]
    fn the_shipped_lame_encodes_a_second_of_stereo() {
        if nodaw_models::runtime::path(nodaw_models::runtime::LAME).is_err() {
            return;
        }
        let mut encoder = Mp3Encoder::new().expect("the shipped LAME loads");
        let samples: Vec<f32> = (0..48_000)
            .flat_map(|frame| {
                let value = (frame as f32 * 440.0 * std::f32::consts::TAU / 48_000.0).sin() * 0.5;
                [value, value]
            })
            .collect();

        encoder.write(&samples).expect("encodes");
        let bytes = encoder.finish().expect("finishes");

        assert!(bytes.len() > 30_000, "{} bytes", bytes.len());
        assert_eq!((bytes[0], bytes[1] & 0xE0), (0xFF, 0xE0));
    }
}
