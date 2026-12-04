export const INSTRUMENT_CHAIN_MACROS: Readonly<Record<string, readonly string[]>> = {
  "guitar-clean": ["sound.drive", "sound.tone"],
  "guitar-crunch": ["sound.drive", "sound.tone"],
  "guitar-lead": ["sound.drive", "sound.tone"],
  "guitar-high-gain": ["sound.drive", "sound.tone"],
  "bass-di": ["sound.drive", "sound.tone"],
  "bass-amp": ["sound.drive", "sound.tone"],
  epiano: ["sound.drive", "sound.motion"],
  "tape-keys": ["sound.drive", "sound.motion"],
  "pad-lush": ["sound.drive", "sound.motion"],
  "pluck-room": ["sound.motion"],
  "lead-delay": ["sound.drive", "sound.motion"],
  "synth-bass": ["sound.drive"],
};

export const GEAR_MACROS: Readonly<Record<"amp" | "cab", string>> = { amp: "sound.drive", cab: "sound.tone" };
