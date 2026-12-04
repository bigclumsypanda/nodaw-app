export interface MixIntentDelta
{
  readonly param: string;
  readonly delta: number;
}

export const MIX_INTENTS: Readonly<Record<string, readonly MixIntentDelta[]>> = {
  warmer: [
    { param: "brightness", delta: -0.08 },
    { param: "drive", delta: 0.15 },
  ],
  "further back": [
    { param: "space", delta: 0.18 },
    { param: "level", delta: -1 },
  ],
  wider: [
    { param: "width", delta: 0.2 },
    { param: "space", delta: 0.05 },
  ],
  punchier: [
    { param: "punch", delta: 0.2 },
  ],
  brighter: [
    { param: "brightness", delta: 0.12 },
  ],
  closer: [
    { param: "space", delta: -0.15 },
    { param: "room", delta: -0.05 },
    { param: "level", delta: 1 },
  ],
  "more room": [
    { param: "room", delta: 0.2 },
  ],
};

export const MIX_INTENT_NAMES: readonly string[] = Object.keys(MIX_INTENTS);
