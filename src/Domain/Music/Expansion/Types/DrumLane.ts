export type DrumLaneSpec = {
  readonly gm: number;
  readonly groove: "kick" | "snare" | "hat" | "perc";
  readonly substitutes: readonly string[];
  readonly playsAs?: string;
};

export type DrumMapEntry = {
  readonly notes: readonly number[];
  readonly cc?: Readonly<Record<string, number>>;
};

export type DrumMap = Readonly<Record<string, DrumMapEntry>>;
