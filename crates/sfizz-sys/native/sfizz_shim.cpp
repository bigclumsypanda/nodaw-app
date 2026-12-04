// SPDX-License-Identifier: BSD-2-Clause
// sfizz's C API lets C++ exceptions escape and unwinding into Rust aborts, so loading calls catch them.

#include "sfizz.h"

#include <cstddef>
#include <cstring>
#include <exception>

// Freewheeling toggles are exported but not declared in sfizz.h.
extern "C" void sfizz_enable_freewheeling(sfizz_synth_t* synth);
extern "C" void sfizz_disable_freewheeling(sfizz_synth_t* synth);

extern "C" unsigned int nodaw_sfizz_random_state(void);
extern "C" void nodaw_sfizz_set_random_state(unsigned int state);
extern "C" void nodaw_sfizz_send_aligned_note_on(sfizz_synth_t* synth, int delay, int note, int velocity, int align_frames);

struct NodawSynth {
    sfizz_synth_t* synth;
    unsigned int random;
    unsigned int loaded;
};

// sfizz draws randomness from a per-thread generator; each synth's own stream is swapped in per call.
class RandomScope {
public:
    explicit RandomScope(void* host)
        : host_(*static_cast<NodawSynth*>(host))
    {
        nodaw_sfizz_set_random_state(host_.random);
    }

    ~RandomScope()
    {
        host_.random = nodaw_sfizz_random_state();
    }

    RandomScope(const RandomScope&) = delete;
    RandomScope& operator=(const RandomScope&) = delete;

private:
    NodawSynth& host_;
};

static sfizz_synth_t* as_synth(void* host)
{
    return static_cast<NodawSynth*>(host)->synth;
}

extern "C" {

void* nodaw_sfizz_create(float sample_rate, int block_frames)
{
    try {
        nodaw_sfizz_set_random_state(0);

        NodawSynth* host = new NodawSynth { sfizz_create_synth(), 0, 0 };

        sfizz_set_sample_rate(host->synth, sample_rate);
        sfizz_set_samples_per_block(host->synth, block_frames);
        host->random = nodaw_sfizz_random_state();
        host->loaded = host->random;

        return host;
    } catch (...) {
        return nullptr;
    }
}

void nodaw_sfizz_free(void* synth)
{
    sfizz_free(as_synth(synth));
    delete static_cast<NodawSynth*>(synth);
}

static void mark_loaded(void* synth)
{
    static_cast<NodawSynth*>(synth)->loaded = nodaw_sfizz_random_state();
}

int nodaw_sfizz_load(void* synth, const char* path)
{
    RandomScope random(synth);

    try {
        const int loaded = sfizz_load_file(as_synth(synth), path) ? 1 : 0;

        mark_loaded(synth);

        return loaded;
    } catch (...) {
        return 0;
    }
}

int nodaw_sfizz_load_string(void* synth, const char* path, const char* text)
{
    RandomScope random(synth);

    try {
        const int loaded = sfizz_load_string(as_synth(synth), path, text) ? 1 : 0;

        mark_loaded(synth);

        return loaded;
    } catch (...) {
        return 0;
    }
}

int nodaw_sfizz_set_preload(void* synth, unsigned int floats)
{
    RandomScope random(synth);

    try {
        sfizz_set_preload_size(as_synth(synth), floats);

        return 1;
    } catch (...) {
        return 0;
    }
}

int nodaw_sfizz_set_num_voices(void* synth, int voices)
{
    RandomScope random(synth);

    try {
        sfizz_set_num_voices(as_synth(synth), voices);

        return 1;
    } catch (...) {
        return 0;
    }
}

void nodaw_sfizz_note_on(void* synth, int delay, int note, int velocity)
{
    RandomScope random(synth);

    sfizz_send_note_on(as_synth(synth), delay, note, velocity);
}

void nodaw_sfizz_note_on_aligned(void* synth, int delay, int note, int velocity, int align_frames)
{
    RandomScope random(synth);

    nodaw_sfizz_send_aligned_note_on(as_synth(synth), delay, note, velocity, align_frames);
}

void nodaw_sfizz_note_off(void* synth, int delay, int note, int velocity)
{
    RandomScope random(synth);

    sfizz_send_note_off(as_synth(synth), delay, note, velocity);
}

void nodaw_sfizz_cc(void* synth, int delay, int cc, int value)
{
    RandomScope random(synth);

    sfizz_send_cc(as_synth(synth), delay, cc, value);
}

void nodaw_sfizz_pitch_wheel(void* synth, int delay, int pitch)
{
    RandomScope random(synth);

    sfizz_send_pitch_wheel(as_synth(synth), delay, pitch);
}

void nodaw_sfizz_render(void* synth, float* left, float* right, int frames)
{
    RandomScope random(synth);

    float* channels[2] = { left, right };

    sfizz_render_block(as_synth(synth), channels, 2, frames);
}

int nodaw_sfizz_active_voices(void* synth)
{
    return sfizz_get_num_active_voices(as_synth(synth));
}

int nodaw_sfizz_num_regions(void* synth)
{
    return sfizz_get_num_regions(as_synth(synth));
}

size_t nodaw_sfizz_preloaded_samples(void* synth)
{
    return sfizz_get_num_preloaded_samples(as_synth(synth));
}

// Bytes in the sample buffers sfizz manages, not the whole heap.
size_t nodaw_sfizz_buffer_bytes(void* synth)
{
    const int bytes = sfizz_get_num_bytes(as_synth(synth));

    return bytes < 0 ? 0 : static_cast<size_t>(bytes);
}

// Comma-separated, or null when none; free with nodaw_sfizz_free_string.
char* nodaw_sfizz_unknown_opcodes(void* synth)
{
    try {
        return sfizz_get_unknown_opcodes(as_synth(synth));
    } catch (...) {
        return nullptr;
    }
}

void nodaw_sfizz_free_string(char* text)
{
    sfizz_free_memory(text);
}

void nodaw_sfizz_all_sound_off(void* synth)
{
    RandomScope random(synth);

    sfizz_all_sound_off(as_synth(synth));
    // Back to the post-load stream so a seek replays the same random round robins; the scope stores it on exit.
    nodaw_sfizz_set_random_state(static_cast<NodawSynth*>(synth)->loaded);
}

void nodaw_sfizz_set_freewheel(void* synth, int enabled)
{
    if (enabled) {
        sfizz_enable_freewheeling(as_synth(synth));
    } else {
        sfizz_disable_freewheeling(as_synth(synth));
    }
}

void nodaw_sfizz_set_quality(void* synth, int mode, int quality)
{
    sfizz_set_sample_quality(as_synth(synth), static_cast<sfizz_process_mode_t>(mode), quality);
}

void nodaw_sfizz_set_oscillator_quality(void* synth, int mode, int quality)
{
    sfizz_set_oscillator_quality(as_synth(synth), static_cast<sfizz_process_mode_t>(mode), quality);
}

} // extern "C"
