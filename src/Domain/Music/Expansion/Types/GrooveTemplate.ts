export type GrooveLaneShape = {
  readonly offsets: ReadonlyArray<number>;
  readonly velocity: ReadonlyArray<number>;
};

export type GrooveTemplate = {
  readonly lanes: Readonly<Partial<Record<"kick" | "snare" | "hat" | "perc", GrooveLaneShape>>>;
  readonly fallback?: GrooveLaneShape;
};
