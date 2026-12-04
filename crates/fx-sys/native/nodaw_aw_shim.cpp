#include <cstddef>
#include <cstring>

#include "airwin_consolidated_base.h"
#include "autogen_airwin/BassAmp.h"
#include "autogen_airwin/Cabs2.h"
#include "autogen_airwin/Channel9.h"
#include "autogen_airwin/FireAmp.h"
#include "autogen_airwin/Galactic3.h"
#include "autogen_airwin/GrindAmp.h"
#include "autogen_airwin/LeadAmp.h"
#include "autogen_airwin/ToTape9.h"
#include "autogen_airwin/Tube2.h"
#include "autogen_airwin/Verbity2.h"
#include "autogen_airwin/Vibrato.h"
#include "autogen_airwin/kCathedral5.h"
#include "autogen_airwin/kPlate140.h"
#include "nodaw_fx_common.h"

namespace
{
constexpr int kMaxParams = 16;
} // namespace

struct nodaw_aw
{
    AirwinConsolidatedBase *effect;
    unsigned char *pristine;
    size_t bytes;
    int params;
    float values[kMaxParams];
    float defaults[kMaxParams];
};

namespace
{
template <class T, int Params> nodaw_aw *make(float sampleRate)
{
    static_assert(Params <= kMaxParams, "raise kMaxParams");

    // Reseeds the rand() replacement so every instance starts from identical state.
    nodaw_fx_reseed();

    T *effect = new T(0);

    effect->setSampleRate(sampleRate);

    auto *handle = new nodaw_aw{};

    handle->effect = effect;
    handle->bytes = sizeof(T);
    handle->pristine = new unsigned char[sizeof(T)];
    handle->params = Params;

    for (int index = 0; index < Params; ++index)
    {
        handle->defaults[index] = effect->getParameter(index);
        handle->values[index] = handle->defaults[index];
    }

    std::memcpy(handle->pristine, static_cast<void *>(effect), sizeof(T));

    return handle;
}

struct Entry
{
    const char *name;
    nodaw_aw *(*create)(float);
};

#define NODAW_AW_ENTRY(Name)                                                                       \
    Entry                                                                                          \
    {                                                                                              \
        #Name, &make<airwinconsolidated::Name::Name, airwinconsolidated::Name::kNumParameters>    \
    }

const Entry kRegistry[] = {
    NODAW_AW_ENTRY(ToTape9), NODAW_AW_ENTRY(Tube2), NODAW_AW_ENTRY(Galactic3),
    NODAW_AW_ENTRY(FireAmp), NODAW_AW_ENTRY(Cabs2),  NODAW_AW_ENTRY(Verbity2),
    NODAW_AW_ENTRY(kCathedral5), NODAW_AW_ENTRY(kPlate140), NODAW_AW_ENTRY(GrindAmp),
    NODAW_AW_ENTRY(LeadAmp), NODAW_AW_ENTRY(BassAmp),
    NODAW_AW_ENTRY(Vibrato), NODAW_AW_ENTRY(Channel9),
};
} // namespace

extern "C"
{
    nodaw_aw *nodaw_aw_create(const char *name, float sampleRate)
    {
        if (name == nullptr || !(sampleRate > 2000.0f))
            return nullptr;

        for (const Entry &entry : kRegistry)
        {
            if (std::strcmp(entry.name, name) != 0)
                continue;

            try
            {
                return entry.create(sampleRate);
            }
            catch (...)
            {
                return nullptr;
            }
        }

        return nullptr;
    }

    void nodaw_aw_destroy(nodaw_aw *handle)
    {
        if (handle == nullptr)
            return;

        delete handle->effect;
        delete[] handle->pristine;
        delete handle;
    }

    int nodaw_aw_param_count(const nodaw_aw *handle) { return handle->params; }

    void nodaw_aw_param_name(nodaw_aw *handle, int index, char *buffer, int length)
    {
        char name[kVstMaxParamStrLen + 1] = {};

        if (index >= 0 && index < handle->params)
            handle->effect->getParameterName(index, name);

        std::strncpy(buffer, name, static_cast<size_t>(length));
        buffer[length - 1] = '\0';
    }

    float nodaw_aw_param_default(const nodaw_aw *handle, int index)
    {
        return index >= 0 && index < handle->params ? handle->defaults[index] : 0.0f;
    }

    void nodaw_aw_set_param(nodaw_aw *handle, int index, float value)
    {
        if (index < 0 || index >= handle->params || !(value == value))
            return;

        float clamped = value < 0.0f ? 0.0f : (value > 1.0f ? 1.0f : value);

        handle->values[index] = clamped;
        handle->effect->setParameter(index, clamped);
    }

    void nodaw_aw_process(nodaw_aw *handle, const float *inLeft, const float *inRight,
                          float *outLeft, float *outRight, int frames)
    {
        NodawFxGuard guard;
        float *inputs[2] = {const_cast<float *>(inLeft), const_cast<float *>(inRight)};
        float *outputs[2] = {outLeft, outRight};

        handle->effect->processReplacing(inputs, outputs, frames);
    }

    void nodaw_aw_reset(nodaw_aw *handle)
    {
        NodawFxGuard guard;

        // In-place restore without allocating: the _canDo set never changes after construction and the object never moves.
        std::memcpy(static_cast<void *>(handle->effect), handle->pristine, handle->bytes);

        for (int index = 0; index < handle->params; ++index)
            handle->effect->setParameter(index, handle->values[index]);
    }
}
