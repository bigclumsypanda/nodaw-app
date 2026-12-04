use std::ffi::{c_char, c_double, c_float, c_int, c_uint, c_ulonglong};

#[repr(C)]
pub struct NodawAw {
    _private: [u8; 0],
}

#[repr(C)]
pub struct NodawCs {
    _private: [u8; 0],
}

#[repr(C)]
pub struct NodawRings {
    _private: [u8; 0],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct NodawRingsControl {
    pub structure: c_float,
    pub brightness: c_float,
    pub damping: c_float,
    pub position: c_float,
    pub note: c_float,
    pub strum: c_int,
    pub internal_exciter: c_int,
}

#[repr(C)]
pub struct NodawElements {
    _private: [u8; 0],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct NodawElementsControl {
    pub gate: c_int,
    pub note: c_float,
    pub strength: c_float,
    pub envelope_shape: c_float,
    pub bow_level: c_float,
    pub bow_timbre: c_float,
    pub blow_level: c_float,
    pub blow_meta: c_float,
    pub blow_timbre: c_float,
    pub strike_level: c_float,
    pub strike_meta: c_float,
    pub strike_timbre: c_float,
    pub geometry: c_float,
    pub brightness: c_float,
    pub damping: c_float,
    pub position: c_float,
    pub space: c_float,
}

#[repr(C)]
pub struct NodawClouds {
    _private: [u8; 0],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct NodawCloudsControl {
    pub position: c_float,
    pub size: c_float,
    pub pitch: c_float,
    pub density: c_float,
    pub texture: c_float,
    pub dry_wet: c_float,
    pub stereo_spread: c_float,
    pub feedback: c_float,
    pub reverb: c_float,
    pub freeze: c_int,
}

#[repr(C)]
pub struct NodawStretch {
    _private: [u8; 0],
}

extern "C" {
    pub fn nodaw_stretch_new(sample_rate: c_float, seed: c_ulonglong) -> *mut NodawStretch;
    pub fn nodaw_stretch_free(handle: *mut NodawStretch);
    pub fn nodaw_stretch_set_transpose(
        handle: *mut NodawStretch,
        semitones: c_float,
        keep_formants: c_int,
    );
    pub fn nodaw_stretch_input_latency(handle: *const NodawStretch) -> c_int;
    pub fn nodaw_stretch_output_latency(handle: *const NodawStretch) -> c_int;
    pub fn nodaw_stretch_output_seek(
        handle: *mut NodawStretch,
        left: *const c_float,
        right: *const c_float,
        input_length: c_int,
    ) -> c_int;
    pub fn nodaw_stretch_process(
        handle: *mut NodawStretch,
        in_left: *const c_float,
        in_right: *const c_float,
        input_samples: c_int,
        out_left: *mut c_float,
        out_right: *mut c_float,
        output_samples: c_int,
    ) -> c_int;

    pub fn nodaw_elements_create(seed: c_uint) -> *mut NodawElements;
    pub fn nodaw_elements_destroy(handle: *mut NodawElements);
    pub fn nodaw_elements_process(
        handle: *mut NodawElements,
        control: *const NodawElementsControl,
        main: *mut c_float,
        aux: *mut c_float,
        frames: c_int,
    );
    pub fn nodaw_elements_reset(handle: *mut NodawElements);
    // Playback mode: 0 granular, 1 stretch, 2 looping delay, 3 spectral; null on failure.
    pub fn nodaw_clouds_create(mode: c_int, seed: c_uint) -> *mut NodawClouds;
    pub fn nodaw_clouds_destroy(handle: *mut NodawClouds);
    pub fn nodaw_clouds_process(
        handle: *mut NodawClouds,
        control: *const NodawCloudsControl,
        in_left: *const c_float,
        in_right: *const c_float,
        out_left: *mut c_float,
        out_right: *mut c_float,
        frames: c_int,
    );
    pub fn nodaw_clouds_reset(handle: *mut NodawClouds);
    // Resonator model: 0 modal, 1 sympathetic strings, 2 string, 3 FM voice; null on failure.
    pub fn nodaw_rings_create(model: c_int, seed: c_uint) -> *mut NodawRings;
    pub fn nodaw_rings_destroy(handle: *mut NodawRings);
    pub fn nodaw_rings_process(
        handle: *mut NodawRings,
        control: *const NodawRingsControl,
        input: *const c_float,
        out: *mut c_float,
        aux: *mut c_float,
        frames: c_int,
    );
    pub fn nodaw_rings_reset(handle: *mut NodawRings);

    pub fn nodaw_aw_create(name: *const c_char, sample_rate: c_float) -> *mut NodawAw;
    pub fn nodaw_aw_destroy(handle: *mut NodawAw);
    pub fn nodaw_aw_param_count(handle: *const NodawAw) -> c_int;
    pub fn nodaw_aw_param_name(
        handle: *mut NodawAw,
        index: c_int,
        buffer: *mut c_char,
        length: c_int,
    );
    pub fn nodaw_aw_param_default(handle: *const NodawAw, index: c_int) -> c_float;
    pub fn nodaw_aw_set_param(handle: *mut NodawAw, index: c_int, value: c_float);
    pub fn nodaw_aw_process(
        handle: *mut NodawAw,
        in_left: *const c_float,
        in_right: *const c_float,
        out_left: *mut c_float,
        out_right: *mut c_float,
        frames: c_int,
    );
    pub fn nodaw_aw_reset(handle: *mut NodawAw);
    pub fn nodaw_cs_param_count() -> c_int;
    pub fn nodaw_cs_create(
        sample_rate: c_float,
        params: *const c_double,
        count: c_int,
    ) -> *mut NodawCs;
    pub fn nodaw_cs_destroy(handle: *mut NodawCs);
    pub fn nodaw_cs_state_bytes(handle: *const NodawCs) -> c_ulonglong;
    pub fn nodaw_cs_process(
        handle: *mut NodawCs,
        in_left: *const c_float,
        in_right: *const c_float,
        out_left: *mut c_float,
        out_right: *mut c_float,
        frames: c_int,
    );
    pub fn nodaw_cs_reset(handle: *mut NodawCs);

    pub fn nodaw_fx_guard_probe();
    pub fn nodaw_fx_guarded_allocations() -> c_ulonglong;
}
