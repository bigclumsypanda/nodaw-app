#include <cstddef>
#include <cstdint>
#include <cstring>
#include <new>

#include "clouds/dsp/granular_processor.h"
#include "nodaw_fx_common.h"
#include "stmlib/utils/random.h"

namespace
{
constexpr size_t kLarge = 118784;
constexpr size_t kSmall = 65536 - 128;
constexpr size_t kBlock = clouds::kMaxBlockSize;
} // namespace

struct nodaw_clouds
{
    clouds::GranularProcessor processor;
    uint8_t large[kLarge];
    uint8_t small[kSmall];
    uint32_t random;
    uint32_t seed;
    unsigned char pristine[sizeof(clouds::GranularProcessor)];
    uint8_t pristine_large[kLarge];
    uint8_t pristine_small[kSmall];
};

// Mirrors `NodawCloudsControl` in src/lib.rs; `pitch` is in semitones.
struct nodaw_clouds_control
{
    float position;
    float size;
    float pitch;
    float density;
    float texture;
    float dry_wet;
    float stereo_spread;
    float feedback;
    float reverb;
    int freeze;
};

namespace
{
// Each handle owns its random stream: stmlib's per-thread state is loaded before every call and saved after.
class RandomScope
{
public:
    explicit RandomScope(nodaw_clouds &handle) : handle_(handle) { stmlib::Random::Seed(handle_.random); }
    ~RandomScope() { handle_.random = stmlib::Random::state(); }
    RandomScope(const RandomScope &) = delete;
    RandomScope &operator=(const RandomScope &) = delete;

private:
    nodaw_clouds &handle_;
};

float unit(float value)
{
    if (!(value > 0.0f))
        return 0.0f;

    return value > 1.0f ? 1.0f : value;
}

int16_t to_short(float value)
{
    const float scaled = value * 32767.0f;

    if (!(scaled > -32768.0f))
        return -32768;

    return scaled > 32767.0f ? 32767 : static_cast<int16_t>(scaled);
}
} // namespace

extern "C"
{
    // `mode`: 0 granular, 1 stretch, 2 looping delay, 3 spectral.
    nodaw_clouds *nodaw_clouds_create(int mode, uint32_t seed)
    {
        if (mode < 0 || mode >= clouds::PLAYBACK_MODE_LAST)
            return nullptr;

        try
        {
            auto *handle = nodaw_new_zeroed<nodaw_clouds>();

            handle->seed = seed;
            handle->random = seed;

            RandomScope random(*handle);

            // The work buffers live inside the handle, which never moves, so the processor's pointers stay valid.
            handle->processor.Init(handle->large, kLarge, handle->small, kSmall);
            handle->processor.set_playback_mode(static_cast<clouds::PlaybackMode>(mode));
            handle->processor.set_quality(0);
            handle->processor.mutable_parameters()->granular.use_deterministic_seed = true;
            handle->processor.Prepare();
            std::memcpy(handle->pristine, static_cast<void *>(&handle->processor), sizeof(clouds::GranularProcessor));
            std::memcpy(handle->pristine_large, handle->large, kLarge);
            std::memcpy(handle->pristine_small, handle->small, kSmall);

            return handle;
        }
        catch (...)
        {
            return nullptr;
        }
    }

    void nodaw_clouds_destroy(nodaw_clouds *handle) { nodaw_delete_zeroed(handle); }

    // Planar stereo at 32 kHz.
    void nodaw_clouds_process(nodaw_clouds *handle, const nodaw_clouds_control *control, const float *in_left, const float *in_right, float *out_left, float *out_right, int frames)
    {
        if (handle == nullptr || control == nullptr || in_left == nullptr || in_right == nullptr || out_left == nullptr || out_right == nullptr || frames <= 0)
            return;

        NodawFxGuard guard;
        RandomScope random(*handle);
        clouds::Parameters *parameters = handle->processor.mutable_parameters();

        parameters->position = unit(control->position);
        parameters->size = unit(control->size);
        parameters->pitch = control->pitch;
        parameters->density = unit(control->density);
        parameters->texture = unit(control->texture);
        parameters->dry_wet = unit(control->dry_wet);
        parameters->stereo_spread = unit(control->stereo_spread);
        parameters->feedback = unit(control->feedback);
        parameters->reverb = unit(control->reverb);
        parameters->freeze = control->freeze != 0;
        parameters->trigger = false;
        parameters->gate = false;

        for (int offset = 0; offset < frames; offset += static_cast<int>(kBlock))
        {
            const size_t size = static_cast<size_t>(frames - offset) < kBlock ? static_cast<size_t>(frames - offset) : kBlock;
            clouds::ShortFrame input[kBlock];
            clouds::ShortFrame output[kBlock];

            for (size_t index = 0; index < size; ++index)
            {
                input[index].l = to_short(in_left[offset + index]);
                input[index].r = to_short(in_right[offset + index]);
            }

            handle->processor.Prepare();
            handle->processor.Process(input, output, size);

            for (size_t index = 0; index < size; ++index)
            {
                out_left[offset + index] = static_cast<float>(output[index].l) / 32768.0f;
                out_right[offset + index] = static_cast<float>(output[index].r) / 32768.0f;
            }
        }
    }

    void nodaw_clouds_reset(nodaw_clouds *handle)
    {
        if (handle == nullptr)
            return;

        NodawFxGuard guard;

        std::memcpy(static_cast<void *>(&handle->processor), handle->pristine, sizeof(clouds::GranularProcessor));
        std::memcpy(handle->large, handle->pristine_large, kLarge);
        std::memcpy(handle->small, handle->pristine_small, kSmall);
        handle->random = handle->seed;
    }
}
