use std::os::raw::{c_char, c_float, c_int, c_void};

extern "C" {
    pub fn nodaw_sfizz_create(sample_rate: c_float, block_frames: c_int) -> *mut c_void;
    pub fn nodaw_sfizz_free(synth: *mut c_void);
    pub fn nodaw_sfizz_load(synth: *mut c_void, path: *const c_char) -> c_int;
    pub fn nodaw_sfizz_load_string(
        synth: *mut c_void,
        path: *const c_char,
        text: *const c_char,
    ) -> c_int;
    pub fn nodaw_sfizz_set_preload(synth: *mut c_void, floats: u32) -> c_int;
    pub fn nodaw_sfizz_set_num_voices(synth: *mut c_void, voices: c_int) -> c_int;
    pub fn nodaw_sfizz_note_on(synth: *mut c_void, delay: c_int, note: c_int, velocity: c_int);
    pub fn nodaw_sfizz_note_on_aligned(
        synth: *mut c_void,
        delay: c_int,
        note: c_int,
        velocity: c_int,
        align_frames: c_int,
    );
    pub fn nodaw_sfizz_note_off(synth: *mut c_void, delay: c_int, note: c_int, velocity: c_int);
    pub fn nodaw_sfizz_cc(synth: *mut c_void, delay: c_int, controller: c_int, value: c_int);
    pub fn nodaw_sfizz_pitch_wheel(synth: *mut c_void, delay: c_int, pitch: c_int);
    pub fn nodaw_sfizz_render(
        synth: *mut c_void,
        left: *mut c_float,
        right: *mut c_float,
        frames: c_int,
    );
    pub fn nodaw_sfizz_active_voices(synth: *mut c_void) -> c_int;
    pub fn nodaw_sfizz_num_regions(synth: *mut c_void) -> c_int;
    pub fn nodaw_sfizz_preloaded_samples(synth: *mut c_void) -> usize;
    pub fn nodaw_sfizz_buffer_bytes(synth: *mut c_void) -> usize;
    // Comma-separated unsupported opcodes, or null; free with `nodaw_sfizz_free_string`.
    pub fn nodaw_sfizz_unknown_opcodes(synth: *mut c_void) -> *mut c_char;
    pub fn nodaw_sfizz_free_string(text: *mut c_char);
    pub fn nodaw_sfizz_all_sound_off(synth: *mut c_void);
    pub fn nodaw_sfizz_set_freewheel(synth: *mut c_void, enabled: c_int);
    pub fn nodaw_sfizz_set_quality(synth: *mut c_void, mode: c_int, quality: c_int);
    pub fn nodaw_sfizz_set_oscillator_quality(synth: *mut c_void, mode: c_int, quality: c_int);
}
