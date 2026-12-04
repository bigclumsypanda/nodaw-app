export const PLUGIN_MACRO_SYNONYMS: readonly { readonly macro: string; readonly patterns: readonly (readonly string[])[]; readonly prefer?: readonly string[] }[] = [
  { macro: "brightness", patterns: [["cutoff"], ["brightness"], ["bright"], ["tone"], ["filter", "freq"]] },
  { macro: "resonance", patterns: [["resonance"], ["reso"], ["emphasis"], ["res"]] },
  { macro: "attack", patterns: [["attack"]], prefer: ["amp", "amplitude", "vca", "volume", "time"] },
  { macro: "release", patterns: [["release"]], prefer: ["amp", "amplitude", "vca", "volume", "time"] },
  { macro: "drive", patterns: [["drive"], ["distortion"], ["saturation"], ["waveshaper"]] },
  { macro: "space", patterns: [["reverb", "mix"], ["reverb"], ["space"], ["room"], ["delay", "mix"]] },
  { macro: "level", patterns: [["volume"], ["level"], ["gain"], ["output"], ["amp"]], prefer: ["global", "master", "main"] },
];

export const PLUGIN_CONTROL_SYNONYMS: readonly (readonly (readonly string[])[])[] = [
  [["threshold"], ["thresh"]],
  [["ratio"]],
  [["makeup"], ["make", "up"]],
  [["knee"]],
  [["dry", "wet"], ["mix"], ["wet"], ["blend"]],
  [["input"]],
  [["ceiling"]],
  [["delay", "time"], ["time", "sync"]],
  [["feedback"], ["regen"]],
  [["decay"], ["size"]],
  [["predelay"], ["pre", "delay"]],
  [["rate"], ["speed"]],
  [["depth"], ["amount"]],
  [["width"]],
  [["freq"], ["frequency"], ["cutoff"]],
  [["gain"]],
  [["q"], ["bandwidth"]],
];

export const PLUGIN_MAIN_CONTROLS_MAX = 16;

export const PLUGIN_MACRO_LIMITS = { min: 4, max: 8 } as const;

export const PLUGIN_OWN_MACRO = /^(?:macro|m)\s*(\d{1,2})\b\s*[:(]?\s*([^)]*)\)?$/iu;

export const UNNAMED_PLUGIN_MACRO = /^macro\d+$/u;

export const PLUGIN_DISPLAY_PARAM = /\b(?:visibility|visible|show|overlay|meter|metering|zoom|graph|display|analy[sz]er|scope|ui)\b/iu;
