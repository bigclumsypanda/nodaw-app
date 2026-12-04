// `level` is dB relative to the role's default fader (0 = role default); semantic controls are 0..1.
export const MIX_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  level: [-60, 12],
  pan: [-1, 1],
  space: [0, 1],
  brightness: [0, 1],
  drive: [0, 1],
  width: [0, 1],
  punch: [0, 1],
  duck: [0, 1],
  echo: [0, 1],
  texture: [0, 1],
  room: [0, 1],
  filter: [0, 1],
  lowcut: [0, 1],
  gate: [0, 1],
  crush: [0, 1],
  stutter: [0, 1],
};

export const MIX_SWITCHES: Readonly<Record<string, readonly string[]>> = {
  auto: ["on", "off"],
  autotrim: ["on", "off"],
  autocomp: ["on", "off"],
  autohpf: ["on", "off"],
  autocuts: ["on", "off"],
  autotilt: ["on", "off"],
  autopan: ["on", "off"],
  "stutter.rate": ["1/4", "1/8", "1/8T", "1/16", "1/16T", "1/32"],
  "stutter.mode": ["gate", "repeat"],
};

export const DEFAULT_SEND_ROLES: ReadonlySet<string> = new Set(["lead", "pad", "keys", "arp"]);
export const DEFAULT_SEND_GAIN_DB = -12;
export const DEFAULT_SEND_SPACE = 10 ** (DEFAULT_SEND_GAIN_DB / 20);

export const MIX_PARAM_DEFAULTS: Readonly<Record<string, number>> = {
  level: 0,
  pan: 0,
  space: 0,
  brightness: 0.5,
  drive: 0,
  width: 0,
  punch: 0,
  duck: 1,
  room: 0,
};
