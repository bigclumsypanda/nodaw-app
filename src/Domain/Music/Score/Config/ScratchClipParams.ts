type ClipValue = string | number | boolean;

const within = (low: number, high: number) => (value: ClipValue): boolean => typeof value === "number" && value >= low && value <= high;

const source = (value: ClipValue): boolean => typeof value === "string" && /^(take:[A-Za-z][\w-]{0,31}|asset:[\w.-]{1,128}|[a-z0-9][\w./-]{0,127})$/u.test(value);

const cue = (value: ClipValue): boolean => (typeof value === "number" && value >= 0 && value <= 3_600) || (typeof value === "string" && /^\d{1,4}(\.\d+)?b$/u.test(value));

export const SCRATCH_CLIP_PARAMS: Readonly<Record<string, { readonly hint: string; readonly valid: (value: ClipValue) => boolean }>> = {
  sample: {
    hint: "`sample=<sound id>` (a one-shot, or any library sound played into a record with notes=), `sample=take:<take>` or `sample=asset:<project sample>`; leave it out for the track's own sound.",
    valid: source,
  },
  stem: {
    hint: "`stem=vocals|drums|bass|other|original` for a take (default vocals).",
    valid: (value) => typeof value === "string" && ["vocals", "drums", "bass", "other", "original"].includes(value),
  },
  notes: {
    hint: "`notes=c4+eb4+g4`: what a sound that is not a recording plays into the record (up to 8 notes; default the key's root at octave 4).",
    valid: (value) => typeof value === "string" && /^[A-Ga-g](#|b)?-?\d(\+[A-Ga-g](#|b)?-?\d){0,7}$/u.test(value),
  },
  from: { hint: "`from=<seconds>` into the recording (`from=1.5`) or `from=<beats>b` at the section's tempo (`from=4b`); default 0.", valid: cue },
  speed: { hint: "`speed=0.25..4`: how fast the hand moves (default 1).", valid: within(0.25, 4) },
  depth: { hint: "`depth=0..1`: how far each stroke moves the record (default 0.5).", valid: within(0, 1) },
  gain: { hint: "`gain=<dB>`, -24..12.", valid: within(-24, 12) },
};
