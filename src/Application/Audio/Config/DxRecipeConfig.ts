export const DX_RECIPE_KEYWORD = "dx";

export const DX_RECIPE_GAIN_DB: readonly [number, number] = [-40, 24];

// LFO waveform names in the voice data's order.
export const DX_LFO_WAVES: readonly string[] = ["triangle", "saw-down", "saw-up", "square", "sine", "sample-hold"];

// Keyboard level scaling curve names in the voice data's order.
export const DX_SCALING_CURVES: readonly string[] = ["-lin", "-exp", "+exp", "+lin"];

export const DX_BANK_VOICES = 32;

export const DX_SYSEX_BANK_BYTES = 4104;
export const DX_SYSEX_VOICE_BYTES = 163;
export const DX_PACKED_VOICE_BYTES = 128;
export const DX_UNPACKED_VOICE_BYTES = 155;
