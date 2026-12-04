use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use super::analysis::{round2, round3, LyricSegment, Lyrics, TimeSpan};
use super::{AnalysisError, Control};

pub const SAMPLE_RATE: u32 = 16_000;
const ABI_VERSION: u32 = 1;
const MARGIN: f64 = 0.5;
const MAX_NO_SPEECH: f32 = 0.6;

type Load = unsafe extern "C" fn(*const c_char, *mut c_char, usize) -> *mut c_void;
type Free = unsafe extern "C" fn(*mut c_void);
type ShouldCancel = extern "C" fn(*mut c_void) -> c_int;
type OnProgress = extern "C" fn(*mut c_void, c_int);
type Transcribe = unsafe extern "C" fn(
    *mut c_void,
    *const f32,
    c_int,
    *const c_char,
    c_int,
    Option<ShouldCancel>,
    Option<OnProgress>,
    *mut c_void,
    *mut c_char,
    usize,
) -> c_int;
type Count = unsafe extern "C" fn(*mut c_void) -> c_int;
type Millis = unsafe extern "C" fn(*mut c_void, c_int) -> i64;
type Text = unsafe extern "C" fn(*mut c_void, c_int) -> *const c_char;
type Score = unsafe extern "C" fn(*mut c_void, c_int) -> f32;
type Language = unsafe extern "C" fn(*mut c_void) -> *const c_char;

pub struct LyricsTranscriber {
    _library: libloading::Library,
    context: *mut c_void,
    free: Free,
    transcribe: Transcribe,
    count: Count,
    start_ms: Millis,
    end_ms: Millis,
    text: Text,
    confidence: Score,
    no_speech: Score,
    language: Language,
    threads: usize,
}

// Send: the queue serializes analyses, and the whisper.cpp context may move between threads.
unsafe impl Send for LyricsTranscriber {}

struct Callbacks<'a, 'b> {
    cancel: &'a AtomicBool,
    control: &'a mut Control<'b>,
}

impl LyricsTranscriber {
    pub fn load(runtime: &Path, model: &Path, threads: usize) -> Result<Self, String> {
        // SAFETY: the library comes from a hash-verified pack built with the
        // shim; only its documented `nodaw_whisper_*` symbols are resolved.
        let library = unsafe { libloading::Library::new(runtime) }
            .map_err(|error| format!("cannot load {}: {error}", runtime.display()))?;

        unsafe {
            let version: libloading::Symbol<unsafe extern "C" fn() -> u32> = library
                .get(b"nodaw_whisper_abi_version\0")
                .map_err(symbol_error)?;

            if version() != ABI_VERSION {
                return Err(format!(
                    "the lyrics runtime speaks ABI {}, NoDAW expects {ABI_VERSION}",
                    version()
                ));
            }

            let load: Load = *library.get(b"nodaw_whisper_load\0").map_err(symbol_error)?;
            let path = CString::new(model.to_string_lossy().as_bytes())
                .map_err(|_| "the model path contains a NUL".to_string())?;
            let mut error = [0 as c_char; 256];
            let context = load(path.as_ptr(), error.as_mut_ptr(), error.len());

            if context.is_null() {
                return Err(message(&error));
            }

            Ok(Self {
                free: *library.get(b"nodaw_whisper_free\0").map_err(symbol_error)?,
                transcribe: *library
                    .get(b"nodaw_whisper_transcribe\0")
                    .map_err(symbol_error)?,
                count: *library
                    .get(b"nodaw_whisper_segment_count\0")
                    .map_err(symbol_error)?,
                start_ms: *library
                    .get(b"nodaw_whisper_segment_start_ms\0")
                    .map_err(symbol_error)?,
                end_ms: *library
                    .get(b"nodaw_whisper_segment_end_ms\0")
                    .map_err(symbol_error)?,
                text: *library
                    .get(b"nodaw_whisper_segment_text\0")
                    .map_err(symbol_error)?,
                confidence: *library
                    .get(b"nodaw_whisper_segment_confidence\0")
                    .map_err(symbol_error)?,
                no_speech: *library
                    .get(b"nodaw_whisper_segment_no_speech\0")
                    .map_err(symbol_error)?,
                language: *library
                    .get(b"nodaw_whisper_language\0")
                    .map_err(symbol_error)?,
                _library: library,
                context,
                threads,
            })
        }
    }

    pub fn transcribe(
        &mut self,
        vocals: &[f32],
        spans: &[TimeSpan],
        control: &mut Control,
    ) -> Result<Lyrics, AnalysisError> {
        if spans.is_empty() {
            return Ok(Lyrics {
                language: None,
                segments: Vec::new(),
                note: Some("no vocals".into()),
            });
        }

        let total: f64 = spans.iter().map(|span| span.end - span.start).sum();
        let mut done = 0.0;
        let mut language: Option<String> = None;
        let mut segments = Vec::new();

        for span in spans {
            let start = (span.start - MARGIN).max(0.0);
            let end = (span.end + MARGIN).min(vocals.len() as f64 / f64::from(SAMPLE_RATE));
            let from = (start * f64::from(SAMPLE_RATE)) as usize;
            let to = ((end * f64::from(SAMPLE_RATE)) as usize).min(vocals.len());

            if to <= from {
                continue;
            }

            let share = (span.end - span.start) / total.max(1e-9);
            let detected =
                self.run(&vocals[from..to], language.as_deref(), control, done, share)?;

            language.get_or_insert(detected);

            for index in 0..unsafe { (self.count)(self.context) } {
                if let Some(segment) = self.segment(index, start, end) {
                    segments.push(segment);
                }
            }

            done += share;
        }

        Ok(Lyrics {
            note: segments
                .is_empty()
                .then(|| "no words recognized".to_string()),
            language,
            segments,
        })
    }

    fn run(
        &mut self,
        samples: &[f32],
        language: Option<&str>,
        control: &mut Control,
        done: f64,
        share: f64,
    ) -> Result<String, AnalysisError> {
        let code = CString::new(language.unwrap_or("auto"))
            .map_err(|_| AnalysisError::Failed("invalid language".into()))?;
        let cancel = control.cancel_flag();
        let mut scoped = control.scoped(done as f32, share as f32);
        let mut callbacks = Callbacks {
            cancel,
            control: &mut scoped,
        };
        let mut error = [0 as c_char; 256];
        let status = unsafe {
            (self.transcribe)(
                self.context,
                samples.as_ptr(),
                samples.len() as c_int,
                code.as_ptr(),
                self.threads as c_int,
                Some(should_cancel),
                Some(on_progress),
                (&mut callbacks as *mut Callbacks).cast(),
                error.as_mut_ptr(),
                error.len(),
            )
        };

        match status {
            0 => Ok(unsafe { text(language_ptr(self.language, self.context)) }),
            1 => Err(AnalysisError::Cancelled),
            _ => Err(AnalysisError::Failed(message(&error))),
        }
    }

    fn segment(&self, index: c_int, offset: f64, limit: f64) -> Option<LyricSegment> {
        let (no_speech, confidence, words, start, end) = unsafe {
            (
                (self.no_speech)(self.context, index),
                (self.confidence)(self.context, index),
                text((self.text)(self.context, index)),
                (self.start_ms)(self.context, index),
                (self.end_ms)(self.context, index),
            )
        };
        let words = words.trim().to_string();

        if no_speech > MAX_NO_SPEECH || !words.chars().any(char::is_alphanumeric) {
            return None;
        }

        let end = (offset + end as f64 / 1000.0).min(limit);

        Some(LyricSegment {
            start: round3((offset + start as f64 / 1000.0).min(end)),
            end: round3(end),
            text: words,
            confidence: round2(confidence),
        })
    }
}

impl Drop for LyricsTranscriber {
    fn drop(&mut self) {
        // SAFETY: the context came from this library and is freed once.
        unsafe { (self.free)(self.context) };
    }
}

unsafe fn language_ptr(language: Language, context: *mut c_void) -> *const c_char {
    language(context)
}

extern "C" fn should_cancel(user: *mut c_void) -> c_int {
    if user.is_null() {
        return 0;
    }

    // SAFETY: `user` is the `Callbacks` of the running `run` call.
    let callbacks = unsafe { &*user.cast::<Callbacks>() };

    c_int::from(callbacks.cancel.load(Ordering::Relaxed))
}

extern "C" fn on_progress(user: *mut c_void, percent: c_int) {
    if user.is_null() {
        return;
    }

    // SAFETY: as above; whisper.cpp calls back on the calling thread.
    let callbacks = unsafe { &mut *user.cast::<Callbacks>() };

    callbacks
        .control
        .progress(percent.clamp(0, 100) as f32 / 100.0);
}

unsafe fn text(pointer: *const c_char) -> String {
    if pointer.is_null() {
        return String::new();
    }

    CStr::from_ptr(pointer).to_string_lossy().into_owned()
}

fn message(error: &[c_char]) -> String {
    if !error.contains(&0) {
        return "the lyrics runtime failed".into();
    }

    // SAFETY: NUL-terminated inside the buffer (checked above).
    unsafe { text(error.as_ptr()) }
}

fn symbol_error(error: libloading::Error) -> String {
    format!("the lyrics runtime lacks a symbol: {error}")
}
