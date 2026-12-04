// CloudSeed calls std::fmod/std::sinf without including <cmath>; MSVC does not reach it through other headers.
#include <cmath>
#include <cstddef>
#include <cstring>
#include <new>

// CloudSeed's parameter display text uses the MSVC-only strcpy_s.
#ifndef _MSC_VER
#define strcpy_s(destination, size, source) std::strncpy((destination), (source), (size))
#endif

#include "DSP/ReverbController.h"
#include "nodaw_fx_common.h"

struct nodaw_cs
{
    Cloudseed::ReverbController *reverb;
    unsigned char *pristine;
    size_t bytes;
};

extern "C"
{
    int nodaw_cs_param_count(void) { return Cloudseed::Parameter::COUNT; }

    nodaw_cs *nodaw_cs_create(float sampleRate, const double *params, int count)
    {
        if (params == nullptr || count != Cloudseed::Parameter::COUNT || !(sampleRate > 2000.0f))
            return nullptr;

        try
        {
            // Reseeds nodaw_fx_rand(), which seeds CloudSeed's modulation phases.
            nodaw_fx_reseed();

            auto *reverb = new Cloudseed::ReverbController(static_cast<int>(sampleRate));

            // SetParameter regenerates heap tap/delay tables: never call it on the audio thread.
            for (int index = 0; index < count; ++index)
                reverb->SetParameter(index, params[index] < 0.0 ? 0.0 : (params[index] > 1.0 ? 1.0 : params[index]));

            reverb->ClearBuffers();

            auto *handle = new nodaw_cs{};

            handle->reverb = reverb;
            handle->bytes = sizeof(Cloudseed::ReverbController);
            handle->pristine = new unsigned char[handle->bytes];
            std::memcpy(handle->pristine, static_cast<void *>(reverb), handle->bytes);

            return handle;
        }
        catch (...)
        {
            return nullptr;
        }
    }

    void nodaw_cs_destroy(nodaw_cs *handle)
    {
        if (handle == nullptr)
            return;

        delete handle->reverb;
        delete[] handle->pristine;
        delete handle;
    }

    unsigned long long nodaw_cs_state_bytes(const nodaw_cs *handle) { return handle->bytes; }

    void nodaw_cs_process(nodaw_cs *handle, const float *inLeft, const float *inRight, float *outLeft,
                          float *outRight, int frames)
    {
        NodawFxGuard guard;

        handle->reverb->Process(const_cast<float *>(inLeft), const_cast<float *>(inRight), outLeft,
                                outRight, frames);
    }

    void nodaw_cs_reset(nodaw_cs *handle)
    {
        NodawFxGuard guard;

        // In-place restore without allocating: the vectors never change after construction and the object never moves.
        std::memcpy(static_cast<void *>(handle->reverb), handle->pristine, handle->bytes);
    }
}
