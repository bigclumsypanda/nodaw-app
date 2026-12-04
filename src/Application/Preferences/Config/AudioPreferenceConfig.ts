import type { AudioPreference } from "../Interfaces/AudioPreference";

export const AUDIO_BUFFER_SIZES = [128, 256, 512, 1_024, 2_048] as const;

export const AUDIO_BUFFER_RANGE = { min: 32, max: 8_192 } as const;

export const PLAYBACK_QUALITIES = ["high", "balanced", "light"] as const;

export const RENDER_AHEAD_MODES = ["auto", "always", "off"] as const;

export const LIGHT_MIN_BUFFER_FRAMES = 512;

export const DEFAULT_AUDIO_PREFERENCE: AudioPreference = {
  bufferFrames: 256,
  deviceId: null,
};
