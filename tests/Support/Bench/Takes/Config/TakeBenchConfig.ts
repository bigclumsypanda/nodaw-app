export const TAKE_BENCH_TOLERANCE = { tempo: 0.5, onsetSeconds: 0.05, boundaryBars: 1 } as const;

export const TAKE_BENCH_SNARE_LANES: ReadonlySet<string> = new Set(["s", "s:rim", "cl"]);
