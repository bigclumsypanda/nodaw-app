import type { TrackMacroView } from "./TrackMacroView";

export interface InspectorTrackView
{
  readonly name: string;
  readonly sound: string;
  readonly role: string;
  readonly layer: boolean;
  readonly parent: string | null;
  readonly kind: "preset" | "patch" | "none";
}

export interface InspectorPartView
{
  readonly label: string;
  readonly bars: number | null;
  readonly keyOverride: string | null;
  readonly tempoOverride: number | null;
}

export interface InspectorView
{
  readonly track: InspectorTrackView | null;
  readonly part: InspectorPartView | null;
  readonly macros: readonly TrackMacroView[];
}
