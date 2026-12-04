export type TakeSketchFacts = {
  readonly tempo: number;
  readonly key: { readonly tonic: number; readonly mode: string };
  readonly meter: string;
  readonly fromMetadata: readonly string[];
  readonly meterNote: string | null;
  readonly feel: string | null;
};
