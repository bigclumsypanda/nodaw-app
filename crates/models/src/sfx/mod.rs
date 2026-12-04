mod abi;

use std::ffi::{c_void, CStr, CString};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use abi::{
    Api, Error, Progress, Request, Result as AbiResult, CONTEXT_CONFIG, OPERATION_GENERATE,
    STATUS_CANCELLED, STATUS_OK,
};

pub const OUTPUT_SAMPLE_RATE: u32 = 44_100;
pub const MAX_SECONDS: f64 = 30.0;
pub const MIN_SECONDS: f64 = 0.25;

#[derive(Debug, Clone)]
pub struct SfxGeneratorFiles {
    pub runtime: PathBuf,
    pub models_dir: PathBuf,
    pub variant: String,
    pub dit_encoding: String,
    pub text_encoder_encoding: String,
    pub autoencoder_encoding: String,
}

#[derive(Debug, Clone)]
pub struct GeneratedClip {
    pub interleaved: Vec<f32>,
    pub channels: usize,
    pub sample_rate: u32,
    pub seed: u64,
}

#[derive(Debug)]
pub enum GenerateError {
    Cancelled,
    Failed(String),
}

impl std::fmt::Display for GenerateError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Cancelled => formatter.write_str("generation canceled"),
            Self::Failed(message) => formatter.write_str(message),
        }
    }
}

pub struct SfxGenerator {
    _library: libloading::Library,
    api: &'static Api,
    context: *mut c_void,
    version: String,
}

// Send: callers serialize generations; libsa3 contexts are not reentrant but may move threads.
unsafe impl Send for SfxGenerator {}

struct Callbacks<'a> {
    cancel: &'a AtomicBool,
    progress: &'a mut dyn FnMut(f32),
}

impl SfxGenerator {
    pub fn load(files: &SfxGeneratorFiles, threads: usize) -> Result<Self, String> {
        // SAFETY: the library comes from a hash-verified pack and exports the
        // documented V1 entry point; nothing else is resolved from it.
        let library = unsafe { libloading::Library::new(&files.runtime) }
            .map_err(|error| format!("cannot load {}: {error}", files.runtime.display()))?;
        let api = unsafe { abi::resolve(&library)? };
        let version = unsafe { CStr::from_ptr((api.runtime_version)()) }
            .to_string_lossy()
            .into_owned();
        let context = Self::create_context(api, files, threads)?;

        Ok(Self {
            _library: library,
            api,
            context,
            version,
        })
    }

    pub fn runtime_version(&self) -> &str {
        &self.version
    }

    pub fn generate(
        &mut self,
        prompt: &str,
        seconds: f64,
        seed: u64,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(f32),
    ) -> Result<GeneratedClip, GenerateError> {
        if !(MIN_SECONDS..=MAX_SECONDS).contains(&seconds) {
            return Err(GenerateError::Failed(format!(
                "seconds must be {MIN_SECONDS}..{MAX_SECONDS}"
            )));
        }

        let prompt = CString::new(prompt)
            .map_err(|_| GenerateError::Failed("the prompt contains a NUL character".into()))?;
        let mut callbacks = Callbacks { cancel, progress };
        let mut request = Request::zeroed();

        // SAFETY: zeroed, sized structs are initialised by the library's own
        // initialisers before any field is set (the V1 contract).
        unsafe { (self.api.request_init)(&mut request) };
        request.operation = OPERATION_GENERATE;
        request.prompt = prompt.as_ptr();
        request.duration_seconds = seconds;
        request.seed = (seed & 0x7fff_ffff_ffff_ffff) as i64;
        request.on_progress = Some(on_progress);
        request.should_cancel = Some(should_cancel);
        request.callback_user = (&mut callbacks as *mut Callbacks).cast();

        let mut result = AbiResult::zeroed();
        let mut error = Error::zeroed();

        unsafe {
            (self.api.result_init)(&mut result);
            (self.api.error_init)(&mut error);
        }

        let status =
            unsafe { (self.api.generate)(self.context, &request, &mut result, &mut error) };

        if status == STATUS_CANCELLED {
            unsafe { (self.api.result_free)(&mut result) };

            return Err(GenerateError::Cancelled);
        }

        if status != STATUS_OK {
            unsafe { (self.api.result_free)(&mut result) };

            return Err(GenerateError::Failed(format!(
                "generation failed: {}",
                error.message()
            )));
        }

        let clip = unsafe { Self::take_clip(&result) };

        unsafe { (self.api.result_free)(&mut result) };

        clip.map_err(GenerateError::Failed)
    }

    fn create_context(
        api: &Api,
        files: &SfxGeneratorFiles,
        threads: usize,
    ) -> Result<*mut c_void, String> {
        let models_dir = c_path(&files.models_dir)?;
        let variant = c_text(&files.variant)?;
        let dit = c_text(&files.dit_encoding)?;
        let text = c_text(&files.text_encoder_encoding)?;
        let autoencoder = c_text(&files.autoencoder_encoding)?;
        let device = c_text("cpu")?;
        let mut config = CONTEXT_CONFIG;
        let mut error = Error::zeroed();
        let mut context: *mut c_void = std::ptr::null_mut();

        unsafe {
            (api.context_config_init)(&mut config);
            (api.error_init)(&mut error);
        }

        config.models_dir = models_dir.as_ptr();
        config.variant = variant.as_ptr();
        config.dit_encoding = dit.as_ptr();
        config.text_encoder_encoding = text.as_ptr();
        config.autoencoder_encoding = autoencoder.as_ptr();
        config.device = device.as_ptr();
        config.cpu_threads = threads.min(64) as i32;

        let status = unsafe { (api.context_create)(&config, &mut context, &mut error) };

        if status != STATUS_OK || context.is_null() {
            return Err(format!("cannot load the SFX model: {}", error.message()));
        }

        Ok(context)
    }

    unsafe fn take_clip(result: &AbiResult) -> Result<GeneratedClip, String> {
        let channels = result.n_channels as usize;
        let frames = result.n_samples as usize;

        if result.samples.is_null() || channels == 0 || channels > 2 || frames == 0 {
            return Err("the SFX model returned no audio".into());
        }

        let planar = std::slice::from_raw_parts(result.samples, channels * frames);
        let mut interleaved = Vec::with_capacity(channels * frames);

        for frame in 0..frames {
            for channel in 0..channels {
                interleaved.push(planar[channel * frames + frame]);
            }
        }

        Ok(GeneratedClip {
            interleaved,
            channels,
            sample_rate: result.sample_rate,
            seed: result.seed,
        })
    }
}

impl Drop for SfxGenerator {
    fn drop(&mut self) {
        // SAFETY: the context came from this API and is destroyed once.
        unsafe { (self.api.context_destroy)(self.context) };
    }
}

extern "C" fn on_progress(user: *mut c_void, progress: *const Progress) {
    if user.is_null() || progress.is_null() {
        return;
    }

    // SAFETY: `user` is the `Callbacks` of the running `generate` call.
    let callbacks = unsafe { &mut *user.cast::<Callbacks>() };
    let fraction = unsafe { (*progress).fraction };

    (callbacks.progress)(fraction.clamp(0.0, 1.0));
}

extern "C" fn should_cancel(user: *mut c_void) -> i32 {
    if user.is_null() {
        return 0;
    }

    let callbacks = unsafe { &*user.cast::<Callbacks>() };

    i32::from(callbacks.cancel.load(Ordering::Relaxed))
}

fn c_text(value: &str) -> Result<CString, String> {
    CString::new(value).map_err(|_| format!("`{value}` contains a NUL character"))
}

fn c_path(path: &Path) -> Result<CString, String> {
    c_text(&path.to_string_lossy())
}
