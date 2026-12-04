export type DrumHit = {
  readonly lane: string;
  readonly bar: number;
  readonly offsetInBar: number;
  readonly velocity: number;
  readonly key: string;
  readonly ornament: "flam" | "drag" | null;
};
