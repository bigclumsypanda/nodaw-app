#include <cstddef>
#include <cstdint>
#include <cstring>
#include <new>

#include "nodaw_fx_common.h"
#include "rings/dsp/part.h"
#include "stmlib/utils/random.h"

namespace
{
constexpr size_t kReverbWords = 32768;
constexpr size_t kBlock = rings::kMaxBlockSize;
} // namespace

struct nodaw_rings
{
    rings::Part part;
    uint16_t reverb[kReverbWords];
    uint32_t random;
    uint32_t seed;
    unsigned char pristine[sizeof(rings::Part)];
};

// Mirrors `NodawRingsControl` in src/lib.rs; `note` is a fractional MIDI note.
struct nodaw_rings_control
{
    float structure;
    float brightness;
    float damping;
    float position;
    float note;
    int strum;
    int internal_exciter;
};

namespace
{
// Each handle owns its random stream: stmlib's per-thread state is loaded before every call and saved after.
class RandomScope
{
public:
    explicit RandomScope(nodaw_rings &handle) : handle_(handle) { stmlib::Random::Seed(handle_.random); }
    ~RandomScope() { handle_.random = stmlib::Random::state(); }
    RandomScope(const RandomScope &) = delete;
    RandomScope &operator=(const RandomScope &) = delete;

private:
    nodaw_rings &handle_;
};

float unit(float value)
{
    if (!(value > 0.0f))
        return 0.0f;

    return value > 1.0f ? 1.0f : value;
}
} // namespace

extern "C"
{
    // `model`: 0 modal, 1 sympathetic strings, 2 string, 3 FM voice.
    nodaw_rings *nodaw_rings_create(int model, uint32_t seed)
    {
        if (model < 0 || model >= rings::RESONATOR_MODEL_LAST)
            return nullptr;

        try
        {
            auto *handle = nodaw_new_zeroed<nodaw_rings>();

            handle->seed = seed;
            handle->random = seed;

            RandomScope random(*handle);

            handle->part.Init(handle->reverb);
            handle->part.set_polyphony(1);
            handle->part.set_model(static_cast<rings::ResonatorModel>(model));
            std::memcpy(handle->pristine, static_cast<void *>(&handle->part), sizeof(rings::Part));

            return handle;
        }
        catch (...)
        {
            return nullptr;
        }
    }

    void nodaw_rings_destroy(nodaw_rings *handle) { nodaw_delete_zeroed(handle); }

    // `in`, `out` and `aux` hold `frames` mono samples at 48 kHz.
    void nodaw_rings_process(nodaw_rings *handle, const nodaw_rings_control *control, const float *in, float *out, float *aux, int frames)
    {
        if (handle == nullptr || control == nullptr || out == nullptr || aux == nullptr || frames <= 0)
            return;

        NodawFxGuard guard;
        RandomScope random(*handle);
        rings::Patch patch = {unit(control->structure), unit(control->brightness), unit(control->damping), unit(control->position)};
        rings::PerformanceState state = {};
        float silence[kBlock] = {};

        state.internal_exciter = control->internal_exciter != 0;
        state.note = control->note;

        for (int offset = 0; offset < frames; offset += static_cast<int>(kBlock))
        {
            const size_t size = static_cast<size_t>(frames - offset) < kBlock ? static_cast<size_t>(frames - offset) : kBlock;

            state.strum = control->strum != 0 && offset == 0;
            handle->part.Process(state, patch, in == nullptr ? silence : in + offset, out + offset, aux + offset, size);
        }
    }

    void nodaw_rings_reset(nodaw_rings *handle)
    {
        if (handle == nullptr)
            return;

        NodawFxGuard guard;

        // The part never moves, so the reverb pointer inside the image stays valid.
        std::memcpy(static_cast<void *>(&handle->part), handle->pristine, sizeof(rings::Part));
        std::memset(handle->reverb, 0, sizeof(handle->reverb));
        handle->random = handle->seed;
    }
}
