export interface InspectorSongFacts
{
  readonly tempo: number;
  readonly key: string;
  readonly meter: string;
  readonly bars: number;
  readonly seconds: number;
  readonly parts: number;
  readonly tracks: number;
}

export interface InspectorTrackFacts
{
  readonly sections: readonly string[];
  readonly sectionCount: number;
  readonly effects: readonly { readonly kind: string; readonly bypass: boolean }[];
  readonly level: number | null;
  readonly pan: number | null;
}
