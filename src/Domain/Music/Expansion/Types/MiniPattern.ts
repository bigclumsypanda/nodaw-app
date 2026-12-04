export type MiniStep = {
  readonly token: string;
  readonly offset: number;
  readonly length: number;
  readonly accent: boolean;
  readonly chance: boolean;
  readonly hold: boolean;
  readonly articulation: "staccato" | "tenuto" | null;
  readonly slur: boolean;
  readonly ornament: "flam" | "drag" | null;
};

export type MiniBar = {
  readonly steps: ReadonlyArray<MiniStep>;
};

export type MiniPattern = {
  readonly bars: ReadonlyArray<MiniBar>;
  readonly errors: ReadonlyArray<{ message: string; hint: string }>;
};

export type MiniParseContext = {
  readonly barIndex: number;
};
