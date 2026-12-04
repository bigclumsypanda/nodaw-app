import type { SoundEditorView } from "./SoundEditorView";
import type { TrackMacroView } from "./TrackMacroView";

export interface SoundDrawerView
{
  readonly sound: string;
  readonly kind: "preset" | "patch" | "project" | "none";
  readonly role: string;
  readonly macros: readonly TrackMacroView[];
  readonly editor: SoundEditorView;
}
