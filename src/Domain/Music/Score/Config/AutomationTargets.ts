export const AUTOMATION_TARGET_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  level: [-60, 12],
  pan: [-1, 1],
  space: [0, 1],
  room: [0, 1],
  filter: [0, 1],
  lowcut: [0, 1],
  gate: [0, 1],
  crush: [0, 1],
  stutter: [0, 1],
};

export const AUTOMATION_MIX_TARGETS: readonly string[] = ["level", "filter", "lowcut"];

export const AUTOMATION_MACRO_BINDINGS: readonly string[] = ["mix.level", "mix.pan", "send.space", "send.room", "sound.cutoff"];

export const AUTOMATION_MACRO_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

export const AUTOMATION_LIMITS = { maxLines: 256, maxPointsPerLine: 64 } as const;

export const AUTOMATION_TARGET_NAMES: readonly string[] = Object.keys(AUTOMATION_TARGET_RANGES);

export const AUTOMATION_LINE_HINT =
  "Write e.g. `auto pad.filter chorus 0.8 -> 0`, `auto lead.pan verse#2 -0.6@1 0.6@5 0@8.3`, `auto keys.level intro -24 -> 0 shape=exp`, `auto lead.fx.glue.thr verse -24 -> -12`, `auto master.filter outro 1 -> 0.3`, `auto bus:drums.level break -12 -> 0` or a macro `auto lead.grit verse 0 -> 1`.";
