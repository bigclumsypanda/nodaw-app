// `channel` is 0..15 (MIDI channel 1..16).
export type PluginArticulationOutput =
  | { readonly type: "note"; readonly key: number; readonly velocity: number; readonly channel: number; readonly hold: boolean }
  | { readonly type: "cc"; readonly controller: number; readonly value: number; readonly channel: number }
  | { readonly type: "program"; readonly program: number; readonly channel: number }
  | { readonly type: "route"; readonly channel: number };

export interface PluginArticulation
{
  readonly title: string;
  readonly outputs: readonly PluginArticulationOutput[];
}

export interface PluginArticulationMap
{
  readonly articulations: Readonly<Record<string, PluginArticulation>>;
  readonly defaultName: string | null;
  readonly source: "vst3" | "reabank" | "sfz" | "manual";
}
