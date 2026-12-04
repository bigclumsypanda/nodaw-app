#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <iostream>
#include <string>
#include <vector>

#include "NAM/activations.h"
#include "NAM/dsp.h"
#include "NAM/get_dsp.h"
#include "NAM/slimmable.h"

int main(int argc, char* argv[])
{
  std::vector<std::string> positional;
  double slim = -1.0;

  for (int i = 1; i < argc; i++)
  {
    const std::string arg(argv[i]);

    if (arg == "--slim" && i + 1 < argc)
    {
      slim = std::strtod(argv[++i], nullptr);
    }
    else
    {
      positional.push_back(arg);
    }
  }

  if (positional.size() != 3)
  {
    std::cerr << "usage: render_reference [--slim <0..1>] <model.nam> <input.f32> <output.f32>\n";
    return 2;
  }

  // Fast tanh, as the official plugin uses.
  nam::activations::Activation::enable_fast_tanh();

  auto model = nam::get_dsp(std::filesystem::path(positional[0]));

  if (slim >= 0.0)
  {
    auto* slimmable = dynamic_cast<nam::SlimmableModel*>(model.get());

    if (slimmable == nullptr)
    {
      std::cerr << "model is not slimmable\n";
      return 1;
    }

    slimmable->SetSlimmableSize(slim);
  }

  model->ResetAndPrewarm(48000.0, 1);

  FILE* in = std::fopen(positional[1].c_str(), "rb");

  if (in == nullptr)
  {
    std::cerr << "cannot read " << positional[1] << "\n";
    return 1;
  }

  std::vector<float> input;
  float sample = 0.0f;

  while (std::fread(&sample, sizeof(float), 1, in) == 1)
    input.push_back(sample);

  std::fclose(in);

  std::vector<float> output(input.size());

  // One sample at a time, so the prewarm length does not depend on a buffer size.
  for (size_t i = 0; i < input.size(); i++)
  {
    NAM_SAMPLE x = input[i];
    NAM_SAMPLE y = 0.0;
    NAM_SAMPLE* inputs[1] = {&x};
    NAM_SAMPLE* outputs[1] = {&y};
    model->process(inputs, outputs, 1);
    output[i] = (float)y;
  }

  FILE* out = std::fopen(positional[2].c_str(), "wb");

  if (out == nullptr)
  {
    std::cerr << "cannot write " << positional[2] << "\n";
    return 1;
  }

  std::fwrite(output.data(), sizeof(float), output.size(), out);
  std::fclose(out);
  return 0;
}
