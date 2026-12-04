function random(seed)
{
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Weights
{
  constructor(seed, scale)
  {
    this.next = random(seed);
    this.scale = scale;
    this.values = [];
  }

  push(count, scale = this.scale)
  {
    for (let i = 0; i < count; i++) {
      this.values.push(Math.round((this.next() * 2 - 1) * scale * 1e5) / 1e5);
    }
  }

  value(value)
  {
    this.values.push(value);
  }

  conv1x1(input, output, bias, groups = 1)
  {
    this.push((input / groups) * (output / groups) * groups);

    if (bias) {
      this.push(output);
    }
  }

  conv1d(input, output, kernel, bias, groups = 1)
  {
    this.push((input / groups) * (output / groups) * groups * kernel);

    if (bias) {
      this.push(output);
    }
  }

  film(condition, dim, film)
  {
    if (film?.active) {
      this.conv1x1(condition, (film.shift ? 2 : 1) * dim, true, film.groups ?? 1);
    }
  }
}

const FILMS = ["conv_pre_film", "conv_post_film", "input_mixin_pre_film", "input_mixin_post_film", "activation_pre_film", "activation_post_film", "layer1x1_post_film", "head1x1_post_film"];

function gated(array, layer)
{
  const mode = Array.isArray(array.gating_mode) ? array.gating_mode[layer] : array.gating_mode ?? (array.gated ? "gated" : "none");
  return mode !== "none";
}

function wavenetWeights(config, weights)
{
  for (const array of config.layers) {
    const channels = array.channels;
    const bottleneck = array.bottleneck ?? channels;
    const condition = array.condition_size;
    const layer1x1 = array.layer1x1 ?? { active: true, groups: 1 };
    const head1x1 = array.head1x1 ?? { active: false, out_channels: channels, groups: 1 };
    const headIn = head1x1.active ? head1x1.out_channels : bottleneck;

    weights.conv1x1(array.input_size, channels, false);

    array.dilations.forEach((_, index) => {
      const kernel = array.kernel_sizes?.[index] ?? array.kernel_size;
      const z = (gated(array, index) ? 2 : 1) * bottleneck;
      weights.conv1d(channels, z, kernel, true, array.groups_input ?? 1);
      weights.conv1x1(condition, z, false, array.groups_input_mixin ?? 1);

      if (layer1x1.active) {
        weights.conv1x1(bottleneck, channels, true, layer1x1.groups);
      }

      if (head1x1.active) {
        weights.conv1x1(bottleneck, head1x1.out_channels, true, head1x1.groups);
      }

      const dims = [channels, z, condition, z, z, bottleneck, channels, head1x1.out_channels];
      FILMS.forEach((name, filmIndex) => weights.film(condition, dims[filmIndex], array[name]));
    });

    const head = array.head ?? { out_channels: array.head_size, kernel_size: 1, bias: array.head_bias };
    weights.conv1d(headIn, head.out_channels, head.kernel_size, head.bias);
  }

  if (config.head) {
    let input = config.layers.at(-1).head?.out_channels ?? config.layers.at(-1).head_size;

    config.head.kernel_sizes.forEach((kernel, index) => {
      const output = index + 1 === config.head.kernel_sizes.length ? config.head.out_channels : config.head.channels;
      weights.conv1d(input, output, kernel, true);
      input = output;
    });
  }

  weights.value(config.head_scale);
}

function lstmWeights(config, weights)
{
  const hidden = config.hidden_size;

  for (let layer = 0; layer < config.num_layers; layer++) {
    const input = layer === 0 ? config.input_size : hidden;
    weights.push(4 * hidden * (input + hidden));
    weights.push(4 * hidden);
    weights.push(2 * hidden, 0.2);
  }

  weights.push((config.out_channels ?? 1) * hidden);
  weights.push(config.out_channels ?? 1);
}

function convnetWeights(config, weights)
{
  config.dilations.forEach((_, index) => {
    const input = index === 0 ? 1 : config.channels;
    weights.conv1d(input, config.channels, 2, !config.batchnorm);

    if (config.batchnorm) {
      weights.push(config.channels, 0.1);

      for (let i = 0; i < config.channels; i++) {
        weights.value(Math.round((0.5 + weights.next()) * 1e5) / 1e5);
      }

      weights.push(config.channels, 1);
      weights.push(config.channels, 0.1);
      weights.value(1e-5);
    }
  });

  weights.push((config.out_channels ?? 1) * config.channels);
  weights.push(config.out_channels ?? 1);
}

function linearWeights(config, weights)
{
  const impulse = random(7);

  for (let i = 0; i < config.receptive_field; i++) {
    weights.value(Math.round((impulse() * 2 - 1) * Math.exp(-i / 40) * 0.3 * 1e5) / 1e5);
  }

  if (config.bias) {
    weights.value(0.01);
  }
}

const EMITTERS = { WaveNet: wavenetWeights, LSTM: lstmWeights, ConvNet: convnetWeights, Linear: linearWeights };

function model(architecture, config, { seed = 1, scale = 0.4, version = "0.7.0", metadata } = {})
{
  if (architecture === "Sequential") {
    return { version, architecture, config, weights: [], sample_rate: 48000, ...(metadata ? { metadata } : {}) };
  }

  const weights = new Weights(seed, scale);
  EMITTERS[architecture](config, weights);
  return { version, architecture, config, weights: weights.values, sample_rate: 48000, ...(metadata ? { metadata } : {}) };
}

function array(input, channels, dilations, extra = {})
{
  return { input_size: input, condition_size: 1, channels, kernel_size: 3, dilations, activation: "Tanh", ...extra };
}

const ALL_FILMS = {
  conv_pre_film: { active: true, shift: true, groups: 1 },
  conv_post_film: { active: true, shift: false, groups: 1 },
  input_mixin_pre_film: { active: true, shift: true, groups: 1 },
  input_mixin_post_film: { active: true, shift: true, groups: 1 },
  activation_pre_film: { active: true, shift: false, groups: 1 },
  activation_post_film: { active: true, shift: true, groups: 1 },
  layer1x1_post_film: { active: true, shift: true, groups: 1 },
  head1x1_post_film: { active: true, shift: true, groups: 1 },
};

const ACTIVATIONS = [
  "Tanh",
  "Hardtanh",
  "Fasttanh",
  "ReLU",
  { type: "LeakyReLU", negative_slope: 0.2 },
  { type: "PReLU", negative_slopes: [0.1, 0.2, 0.3, 0.05] },
  "Sigmoid",
  "SiLU",
  "Hardswish",
  { type: "LeakyHardtanh", min_val: -0.5, max_val: 0.8, min_slope: 0.1, max_slope: 0.05 },
  "Softsign",
];

export function fixtureModels()
{
  const lite = (channels, head, dilations) => array(1, channels, dilations, { head_size: head, head_bias: false });

  return [
    {
      name: "gen-wavenet-gated",
      model: model("WaveNet", {
        layers: [array(1, 4, [1, 2, 4], { head_size: 3, head_bias: false, gated: true }), array(4, 3, [8, 1], { head_size: 1, head_bias: true, gated: true })],
        head_scale: 0.05,
      }, { seed: 2 }),
    },
    {
      name: "gen-wavenet-blended",
      model: model("WaveNet", {
        layers: [
          array(1, 4, [1, 3, 9], {
            head_size: 1,
            head_bias: true,
            activation: { type: "LeakyReLU", negative_slope: 0.05 },
            gating_mode: ["blended", "none", "gated"],
            secondary_activation: ["Hardtanh", "Sigmoid", "Softsign"],
          }),
        ],
        head_scale: 0.1,
      }, { seed: 3 }),
    },
    {
      name: "gen-wavenet-activations",
      model: model("WaveNet", { layers: [array(1, 4, ACTIVATIONS.map((_, index) => (index % 4) + 1), { head_size: 1, head_bias: true, activation: ACTIVATIONS })], head_scale: 0.1 }, { seed: 4 }),
    },
    {
      name: "gen-wavenet-groups",
      model: model("WaveNet", {
        layers: [
          array(1, 6, [1, 2], {
            bottleneck: 4,
            groups_input: 2,
            groups_input_mixin: 1,
            layer1x1: { active: true, groups: 2 },
            head1x1: { active: true, out_channels: 4, groups: 2 },
            head: { out_channels: 2, kernel_size: 3, bias: true, head_dilation: 2 },
          }),
          array(6, 2, [4], { head: { out_channels: 1, kernel_size: 2, bias: false } }),
        ],
        head_scale: 0.1,
      }, { seed: 5 }),
    },
    {
      name: "gen-wavenet-film",
      model: model("WaveNet", {
        layers: [array(1, 4, [1, 2], { head1x1: { active: true, out_channels: 2, groups: 1 }, head_size: 1, head_bias: true, gating_mode: "gated", ...ALL_FILMS })],
        head_scale: 0.1,
      }, { seed: 6, scale: 0.3 }),
    },
    {
      name: "gen-wavenet-post-head",
      model: model("WaveNet", {
        layers: [array(1, 4, [1, 2, 4], { head_size: 3, head_bias: true })],
        head_scale: 0.3,
        head: { channels: 4, out_channels: 1, kernel_sizes: [3, 2], activation: "SiLU" },
      }, { seed: 7 }),
    },
    {
      name: "gen-wavenet-no-layer1x1",
      model: model("WaveNet", { layers: [array(1, 3, [1, 2, 4], { head_size: 1, head_bias: true, layer1x1: { active: false, groups: 1 } })], head_scale: 0.1 }, { seed: 8 }),
    },
    {
      name: "gen-wavenet-a1-lite",
      model: model("WaveNet", {
        layers: [lite(12, 6, [1, 2, 4, 8, 16, 32, 64]), { ...array(12, 6, [128, 256, 512, 1, 2, 4, 8, 16, 32, 64, 128, 256, 512]), head_size: 1, head_bias: true }],
        head_scale: 0.02,
      }, {
        seed: 9,
        scale: 0.3,
        version: "0.5.4",
        metadata: { loudness: -21.5, input_level_dbu: 18.3, output_level_dbu: 12.3, gear_type: "amp", gear_make: "Fixture", gear_model: "Lite", tone_type: "crunch", name: "A1 lite shape" },
      }),
    },
    {
      name: "gen-wavenet-a2-lite",
      model: model("WaveNet", {
        layers: [{
          ...array(1, 3, [1, 3, 7, 17, 41, 101, 239, 1, 3, 7, 17, 41, 101, 239, 1, 13, 1, 3, 7, 17, 41, 101, 239]),
          kernel_size: undefined,
          kernel_sizes: [...Array(14).fill(6), 15, 15, ...Array(7).fill(6)],
          activation: { type: "LeakyReLU", negative_slope: 0.01 },
          head: { out_channels: 1, kernel_size: 16, bias: true },
        }],
        head_scale: 0.01,
      }, { seed: 10, scale: 0.35 }),
    },
    { name: "gen-lstm", model: model("LSTM", { num_layers: 2, input_size: 1, hidden_size: 5 }, { seed: 11, scale: 0.6 }) },
    { name: "gen-convnet-batchnorm", model: model("ConvNet", { channels: 4, dilations: [1, 2, 4, 8], batchnorm: true, activation: "Tanh" }, { seed: 12 }) },
    { name: "gen-convnet-bias", model: model("ConvNet", { channels: 4, dilations: [1, 3], batchnorm: false, activation: "ReLU" }, { seed: 13 }) },
    { name: "gen-linear", model: model("Linear", { receptive_field: 300, bias: true, in_channels: 1, out_channels: 1 }) },
    {
      name: "gen-sequential",
      model: model("Sequential", {
        models: [
          model("WaveNet", { layers: [array(1, 3, [1, 2], { head_size: 1, head_bias: true })], head_scale: 0.2 }, { seed: 14 }),
          model("Linear", { receptive_field: 64, bias: false, in_channels: 1, out_channels: 1 }),
        ],
      }),
    },
  ];
}

export function benchModels()
{
  const shapes = { standard: [16, 8], lite: [12, 6], feather: [8, 4], nano: [4, 2] };
  const short = [1, 2, 4, 8, 16, 32, 64];
  const long = [128, 256, 512, 1, 2, 4, 8, 16, 32, 64, 128, 256, 512];
  const full = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512];

  return Object.entries(shapes).map(([size, [channels, head]]) => ({
    name: `a1-${size}`,
    model: model("WaveNet", {
      layers: [
        array(1, channels, size === "standard" ? full : short, { head_size: head, head_bias: false }),
        array(channels, head, size === "standard" ? full : long, { head_size: 1, head_bias: true }),
      ],
      head_scale: 0.02,
    }, { seed: 20, scale: 0.3 }),
  }));
}

export const CORE_EXAMPLES = [
  { file: "wavenet.nam" },
  { file: "lstm.nam" },
  { file: "wavenet_condition_dsp.nam" },
  { file: "wavenet_a2_feature_test.nam" },
  { file: "slimmable_wavenet.nam" },
  { file: "slimmable_container.nam" },
  { file: "slimmable_container.nam", slim: 0.5 },
  { file: "slimmable_container.nam", slim: 0.1 },
];
