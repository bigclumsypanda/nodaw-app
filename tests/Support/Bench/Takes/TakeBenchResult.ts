export type TakeBenchResult = {
  readonly song: string;
  readonly tempo: { readonly truth: number; readonly found: number; readonly ok: boolean };
  readonly meter: { readonly truth: string; readonly found: string; readonly ok: boolean };
  readonly key: { readonly truth: string; readonly found: string; readonly ok: boolean; readonly relative: boolean };
  readonly chords: { readonly bars: number; readonly root: number; readonly exact: number };
  readonly boundaries: { readonly truth: readonly number[]; readonly found: readonly number[]; readonly f: number };
  readonly kick: number | null;
  readonly snare: number | null;
  readonly form: string;
};
