type ClipValue = string | number | boolean;

const whole = (low: number, high: number) => (value: ClipValue): boolean => typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;

const within = (low: number, high: number) => (value: ClipValue): boolean => typeof value === "number" && value >= low && value <= high;

const oneOf = (...values: readonly string[]) => (value: ClipValue): boolean => typeof value === "string" && values.includes(value);

export const AUDIO_CLIP_PARAMS: Readonly<Record<string, { readonly hint: string; readonly valid: (value: ClipValue) => boolean }>> = {
  from: { hint: "`from=<take bar>`, 1 or more (bars as in the take card).", valid: whole(1, 10_000) },
  bars: { hint: "`bars=<count>`, 1..512 (the take's bars with `from=`, else the song's bars to play).", valid: whole(1, 512) },
  offset: { hint: "`offset=<seconds>` into the file, 0..3600, for a clip without `from=` (`warp=off`).", valid: within(0, 3_600) },
  at: { hint: "`at=<bar of the section>`, 1 or more (default 1).", valid: whole(1, 10_000) },
  beat: { hint: "`beat=<n>`: the beat of bar `at` the clip starts on, 1 up to the bar's beats (default 1).", valid: whole(1, 32) },
  gain: { hint: "`gain=<dB>`, -24..12.", valid: within(-24, 12) },
  semitones: { hint: "`semitones=<n>`, -12..12; leave it out for the song's key.", valid: whole(-12, 12) },
  warp: { hint: "`warp=on|off` (off plays at the take's own speed).", valid: oneOf("on", "off") },
  formants: { hint: "`formants=keep|shift`.", valid: oneOf("keep", "shift") },
  fade: { hint: "`fade=<ms>`, 0..2000, both ends (default 10).", valid: within(0, 2_000) },
  fadein: { hint: "`fadein=<ms>`, 0..2000, the start's fade (else `fade`).", valid: within(0, 2_000) },
  fadeout: { hint: "`fadeout=<ms>`, 0..2000, the end's fade (else `fade`).", valid: within(0, 2_000) },
  mute: { hint: "`mute=on|off`: a muted clip stays on the track but does not play.", valid: oneOf("on", "off") },
  reverse: { hint: "`reverse=on|off`: plays the clip backwards on the same beats.", valid: oneOf("on", "off") },
  separation: { hint: "`separation=auto|clean|fast` (vocals: clean Mel-RoFormer or fast HTDemucs).", valid: oneOf("auto", "clean", "fast") },
};
