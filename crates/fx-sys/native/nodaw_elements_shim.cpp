#include <cstddef>
#include <cstdint>
#include <cstring>
#include <new>

#include "elements/dsp/part.h"
#include "nodaw_fx_common.h"
#include "stmlib/utils/random.h"

namespace
{
constexpr size_t kReverbWords = 32768;
constexpr size_t kBlock = elements::kMaxBlockSize;
} // namespace

struct nodaw_elements
{
    elements::Part part;
    uint16_t reverb[kReverbWords];
    uint32_t random;
    uint32_t seed;
    unsigned char pristine[sizeof(elements::Part)];
};

// Mirrors `NodawElementsControl` in src/lib.rs; `note` is a fractional MIDI note.
struct nodaw_elements_control
{
    int gate;
    float note;
    float strength;
    float envelope_shape;
    float bow_level;
    float bow_timbre;
    float blow_level;
    float blow_meta;
    float blow_timbre;
    float strike_level;
    float strike_meta;
    float strike_timbre;
    float geometry;
    float brightness;
    float damping;
    float position;
    float space;
};

namespace
{
// Each handle owns its random stream: stmlib's per-thread state is loaded before every call and saved after.
class RandomScope
{
public:
    explicit RandomScope(nodaw_elements &handle) : handle_(handle) { stmlib::Random::Seed(handle_.random); }
    ~RandomScope() { handle_.random = stmlib::Random::state(); }
    RandomScope(const RandomScope &) = delete;
    RandomScope &operator=(const RandomScope &) = delete;

private:
    nodaw_elements &handle_;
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
    nodaw_elements *nodaw_elements_create(uint32_t seed)
    {
        try
        {
            auto *handle = nodaw_new_zeroed<nodaw_elements>();

            handle->seed = seed;
            handle->random = seed;

            RandomScope random(*handle);
            uint32_t signature = seed;

            handle->part.Init(handle->reverb);
            handle->part.Seed(&signature, 1);
            std::memcpy(handle->pristine, static_cast<void *>(&handle->part), sizeof(elements::Part));

            return handle;
        }
        catch (...)
        {
            return nullptr;
        }
    }

    void nodaw_elements_destroy(nodaw_elements *handle) { nodaw_delete_zeroed(handle); }

    // `main` and `aux` take `frames` mono samples at 32 kHz.
    void nodaw_elements_process(nodaw_elements *handle, const nodaw_elements_control *control, float *main, float *aux, int frames)
    {
        if (handle == nullptr || control == nullptr || main == nullptr || aux == nullptr || frames <= 0)
            return;

        NodawFxGuard guard;
        RandomScope random(*handle);
        elements::Patch *patch = handle->part.mutable_patch();
        elements::PerformanceState state = {control->gate != 0, control->note, 0.0f, unit(control->strength)};
        float silence[kBlock] = {};

        patch->exciter_envelope_shape = unit(control->envelope_shape);
        patch->exciter_bow_level = unit(control->bow_level);
        patch->exciter_bow_timbre = unit(control->bow_timbre);
        patch->exciter_blow_level = unit(control->blow_level);
        patch->exciter_blow_meta = unit(control->blow_meta);
        patch->exciter_blow_timbre = unit(control->blow_timbre);
        patch->exciter_strike_level = unit(control->strike_level);
        patch->exciter_strike_meta = unit(control->strike_meta);
        patch->exciter_strike_timbre = unit(control->strike_timbre);
        patch->resonator_geometry = unit(control->geometry);
        patch->resonator_brightness = unit(control->brightness);
        patch->resonator_damping = unit(control->damping);
        patch->resonator_position = unit(control->position);
        patch->space = unit(control->space);

        for (int offset = 0; offset < frames; offset += static_cast<int>(kBlock))
        {
            const size_t size = static_cast<size_t>(frames - offset) < kBlock ? static_cast<size_t>(frames - offset) : kBlock;

            handle->part.Process(state, silence, silence, main + offset, aux + offset, size);
        }
    }

    void nodaw_elements_reset(nodaw_elements *handle)
    {
        if (handle == nullptr)
            return;

        NodawFxGuard guard;

        std::memcpy(static_cast<void *>(&handle->part), handle->pristine, sizeof(elements::Part));
        std::memset(handle->reverb, 0, sizeof(handle->reverb));
        handle->random = handle->seed;
    }
}
