export type DrumFillPlan = {
  readonly bars: ReadonlySet<number>;
  readonly size: number;
  readonly intensity: number;
  readonly style: "toms" | "snare" | "sparse";
  readonly crash: boolean;
};
