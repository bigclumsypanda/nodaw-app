// Offline only: configure and process allocate, so never call these on the audio thread.

#include <new>

#include "signalsmith-stretch.h"

namespace {

using Stretch = signalsmith::stretch::SignalsmithStretch<float>;

struct Stereo
{
  const float *left;
  const float *right;

  const float *operator[](int channel) const
  {
    return channel == 0 ? left : right;
  }
};

struct StereoOut
{
  float *left;
  float *right;

  float *operator[](int channel) const
  {
    return channel == 0 ? left : right;
  }
};

}  // namespace

struct NodawStretch
{
  Stretch stretch;

  // Seeded per instance, so the same input always gives the same output.
  explicit NodawStretch(long seed) : stretch(seed) {}
};

extern "C" {

NodawStretch *nodaw_stretch_new(float sample_rate, unsigned long long seed)
{
  try {
    auto *handle = new NodawStretch(static_cast<long>(seed));

    handle->stretch.presetDefault(2, sample_rate);

    return handle;
  } catch (...) {
    return nullptr;
  }
}

void nodaw_stretch_free(NodawStretch *handle)
{
  delete handle;
}

void nodaw_stretch_set_transpose(NodawStretch *handle, float semitones, int keep_formants)
{
  handle->stretch.setTransposeSemitones(semitones);
  handle->stretch.setFormantFactor(1.0f, keep_formants != 0);
  handle->stretch.setFormantBase(0.0f);
}

int nodaw_stretch_input_latency(const NodawStretch *handle)
{
  return handle->stretch.inputLatency();
}

int nodaw_stretch_output_latency(const NodawStretch *handle)
{
  return handle->stretch.outputLatency();
}

// Feed `inputLatency + rate * outputLatency` samples; the next output aligns to the input's first sample.
int nodaw_stretch_output_seek(NodawStretch *handle, const float *left, const float *right, int input_length)
{
  try {
    handle->stretch.outputSeek(Stereo{left, right}, input_length);

    return 1;
  } catch (...) {
    return 0;
  }
}

int nodaw_stretch_process(NodawStretch *handle, const float *in_left, const float *in_right, int input_samples, float *out_left, float *out_right, int output_samples)
{
  try {
    handle->stretch.process(Stereo{in_left, in_right}, input_samples, StereoOut{out_left, out_right}, output_samples);

    return 1;
  } catch (...) {
    return 0;
  }
}

}  // extern "C"
