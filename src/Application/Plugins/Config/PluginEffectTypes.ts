export const PLUGIN_EFFECT_TYPES: readonly (readonly [type: string, words: readonly string[]])[] = [
  ["eq", ["equalizer", "equaliser", "eq", "matcher"]],
  ["filter", ["filter"]],
  ["dynamics", ["compressor", "limiter", "gate", "expander", "dynamics", "transient", "maximizer", "maximiser", "clipper", "de-esser", "deesser", "autogain"]],
  ["reverb", ["reverb", "room", "hall", "plate", "verb"]],
  ["delay", ["delay", "echo"]],
  ["modulation", ["chorus", "flanger", "phaser", "tremolo", "vibrato", "modulation", "rotary", "ensemble"]],
  ["distortion", ["distortion", "saturation", "saturator", "overdrive", "amp", "amplifier", "bitcrusher", "fuzz", "tube", "tape", "waveshaper"]],
  ["pitch", ["pitch-shifter", "pitch", "harmonizer", "vocoder"]],
];

export const PLUGIN_EFFECT_PRODUCT_TYPES: Readonly<Record<string, string>> = {
  valhallasupermassive: "reverb",
  valhallavintageverb: "reverb",
  valhallaroom: "reverb",
  valhallaplate: "reverb",
  valhallashimmer: "reverb",
  valhalladelay: "delay",
  protoverb: "reverb",
  tdrkotelnikov: "dynamics",
  chowcentaur: "distortion",
  nrr1: "distortion",
  theanvil: "distortion",
  neuralampmodeler: "distortion",
};

export const PLUGIN_EFFECT_FALLBACK_TYPE = "utility";
