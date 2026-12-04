// Mirror of libsa3_v1.h (ABI V1): field order and types must match the header; a mismatch is a wrong request, not a build error.

use std::ffi::{c_char, c_void, CStr};

pub const ABI_VERSION: u32 = 1;
pub const STATUS_OK: i32 = 0;
pub const STATUS_CANCELLED: i32 = 3;
pub const OPERATION_GENERATE: i32 = 0;

#[repr(C)]
pub struct Error {
    pub size: u32,
    pub code: i32,
    pub message: [c_char; 1024],
}

impl Error {
    pub fn zeroed() -> Self {
        // SAFETY: plain integers and a byte array; all-zero is valid.
        let mut error: Self = unsafe { std::mem::zeroed() };

        error.size = std::mem::size_of::<Self>() as u32;

        error
    }

    pub fn message(&self) -> String {
        let terminated = self.message.contains(&0);

        if !terminated {
            return "unknown error".into();
        }

        // SAFETY: NUL-terminated inside the array (checked above).
        unsafe { CStr::from_ptr(self.message.as_ptr()) }
            .to_string_lossy()
            .into_owned()
    }
}

#[repr(C)]
pub struct ContextConfig {
    pub size: u32,
    pub models_dir: *const c_char,
    pub adapters_dir: *const c_char,
    pub variant: *const c_char,
    pub dit_encoding: *const c_char,
    pub text_encoder_encoding: *const c_char,
    pub autoencoder_encoding: *const c_char,
    pub device: *const c_char,
    pub cpu_threads: i32,
}

pub const CONTEXT_CONFIG: ContextConfig = ContextConfig {
    size: std::mem::size_of::<ContextConfig>() as u32,
    models_dir: std::ptr::null(),
    adapters_dir: std::ptr::null(),
    variant: std::ptr::null(),
    dit_encoding: std::ptr::null(),
    text_encoder_encoding: std::ptr::null(),
    autoencoder_encoding: std::ptr::null(),
    device: std::ptr::null(),
    cpu_threads: 0,
};

#[repr(C)]
pub struct AudioView {
    pub size: u32,
    pub samples: *const f32,
    pub n_samples: u64,
    pub n_channels: u32,
    pub sample_rate: u32,
    pub layout: i32,
    pub reserved: u32,
}

#[repr(C)]
pub struct Adapter {
    pub size: u32,
    pub path_or_name: *const c_char,
    pub strength: f32,
}

#[repr(C)]
pub struct Loudness {
    pub size: u32,
    pub peak_normalize: i32,
    pub peak_normalize_db: f32,
    pub limiter: i32,
    pub limiter_ceiling_db: f32,
    pub limiter_knee: f32,
    pub latent_rescale: f32,
    pub latent_shift: f32,
}

#[repr(C)]
pub struct Continuation {
    pub size: u32,
    pub splice_source: i32,
    pub mask_overlap_seconds: f32,
    pub crossfade_seconds: f32,
    pub gain_match: i32,
}

#[repr(C)]
pub struct Progress {
    pub size: u32,
    pub stage: i32,
    pub stage_name: *const c_char,
    pub step: i32,
    pub total: i32,
    pub fraction: f32,
}

pub type ProgressCallback = extern "C" fn(*mut c_void, *const Progress);
pub type CancelCallback = extern "C" fn(*mut c_void) -> i32;

#[repr(C)]
pub struct Request {
    pub size: u32,
    pub operation: i32,
    pub prompt: *const c_char,
    pub negative_prompt: *const c_char,
    pub duration_seconds: f64,
    pub steps: i32,
    pub seed: i64,
    pub cfg_scale: f32,
    pub distribution_shift: i32,
    pub distribution_shift_params: [f32; 4],
    pub residency: i32,
    pub input_audio: AudioView,
    pub transform_noise_level: f32,
    pub generation_tail_padding_seconds: f32,
    pub continuation_tail_padding_seconds: f32,
    pub adapters: *const Adapter,
    pub adapter_count: u32,
    pub adapter_stride: u32,
    pub loudness: Loudness,
    pub continuation: Continuation,
    pub encode_chunk_size: i32,
    pub encode_overlap: i32,
    pub decode_chunk_size: i32,
    pub decode_overlap: i32,
    pub on_progress: Option<ProgressCallback>,
    pub should_cancel: Option<CancelCallback>,
    pub callback_user: *mut c_void,
    pub sampler: i32,
    pub sigma_min: f32,
    pub sigma_max: f32,
    pub conditioning_seconds_start: f64,
    pub conditioning_seconds_total: f64,
    pub legacy_schedule: u32,
}

impl Request {
    pub fn zeroed() -> Self {
        // SAFETY: integers, floats, raw pointers and `Option<fn>`; all-zero
        // is a valid value of each.
        let mut request: Self = unsafe { std::mem::zeroed() };

        request.size = std::mem::size_of::<Self>() as u32;

        request
    }
}

#[repr(C)]
pub struct Result {
    pub size: u32,
    pub samples: *mut f32,
    pub n_samples: u64,
    pub n_channels: u32,
    pub sample_rate: u32,
    pub layout: i32,
    pub seed: u64,
    pub decoded_peak: f32,
    pub peak_normalize_gain_set: i32,
    pub peak_normalize_gain: f32,
    pub limiter_limited_fraction_set: i32,
    pub limiter_limited_fraction: f32,
    pub safety_gain_set: i32,
    pub safety_gain: f32,
    pub final_peak: f32,
    pub latent_factor: f32,
    pub splice_applied: i32,
    pub splice_end_seconds: f32,
    pub splice_crossfade_seconds: f32,
    pub splice_gain: f32,
    pub mask_start_seconds: f32,
    pub mask_overlap_seconds: f32,
}

impl Result {
    pub fn zeroed() -> Self {
        // SAFETY: integers, floats and a null pointer.
        let mut result: Self = unsafe { std::mem::zeroed() };

        result.size = std::mem::size_of::<Self>() as u32;

        result
    }
}

type Reserved = Option<extern "C" fn()>;

#[repr(C)]
pub struct Api {
    pub size: u32,
    pub abi_version: u32,
    pub runtime_version: extern "C" fn() -> *const c_char,
    pub error_init: unsafe extern "C" fn(*mut Error),
    pub context_config_init: unsafe extern "C" fn(*mut ContextConfig),
    pub request_init: unsafe extern "C" fn(*mut Request),
    audio_view_init: Reserved,
    adapter_init: Reserved,
    loudness_init: Reserved,
    continuation_init: Reserved,
    pub result_init: unsafe extern "C" fn(*mut Result),
    lora_convert_init: Reserved,
    pub context_create:
        unsafe extern "C" fn(*const ContextConfig, *mut *mut c_void, *mut Error) -> i32,
    pub context_unload: unsafe extern "C" fn(*mut c_void),
    pub context_destroy: unsafe extern "C" fn(*mut c_void),
    pub generate: unsafe extern "C" fn(*mut c_void, *const Request, *mut Result, *mut Error) -> i32,
    pub result_free: unsafe extern "C" fn(*mut Result),
    convert_lora: Reserved,
}

type GetApi = unsafe extern "C" fn(u32) -> *const Api;

/// # Safety
/// `library` must be a libsa3 build exporting `sa3_get_api`.
pub unsafe fn resolve(library: &libloading::Library) -> std::result::Result<&'static Api, String> {
    let get_api: libloading::Symbol<GetApi> = library
        .get(b"sa3_get_api\0")
        .map_err(|error| format!("the SFX runtime lacks sa3_get_api: {error}"))?;
    let api = get_api(ABI_VERSION);

    if api.is_null() {
        return Err("the SFX runtime does not offer ABI V1".into());
    }

    let api = &*api;

    if api.abi_version != ABI_VERSION || (api.size as usize) < std::mem::size_of::<Api>() {
        return Err("the SFX runtime's V1 table is incomplete".into());
    }

    Ok(api)
}

#[cfg(test)]
mod tests {
    use std::mem::{offset_of, size_of};

    use super::*;

    #[test]
    fn layouts_match_the_v1_header() {
        assert_eq!(size_of::<Error>(), 1032);
        assert_eq!(offset_of!(ContextConfig, cpu_threads), 64);
        assert_eq!(size_of::<AudioView>(), 40);
        assert_eq!(offset_of!(Request, duration_seconds), 24);
        assert_eq!(offset_of!(Request, seed), 40);
        assert_eq!(offset_of!(Request, residency), 72);
        assert_eq!(offset_of!(Request, input_audio), 80);
        assert_eq!(offset_of!(Request, adapters), 136);
        assert_eq!(offset_of!(Request, loudness), 152);
        assert_eq!(offset_of!(Request, continuation), 184);
        assert_eq!(offset_of!(Request, on_progress), 224);
        assert_eq!(offset_of!(Request, callback_user), 240);
        assert_eq!(offset_of!(Request, legacy_schedule), 280);
        assert_eq!(offset_of!(Result, seed), 40);
        assert_eq!(size_of::<Request>(), 288);
        assert_eq!(size_of::<Result>(), 112);
        assert_eq!(size_of::<Progress>(), 32);
        assert_eq!(size_of::<ContextConfig>(), 72);
        assert_eq!(offset_of!(Api, generate), 112);
    }
}
