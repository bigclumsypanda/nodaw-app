import type { SoundEffectView } from "../Types/SoundEffectView";
import type { SoundEffectActions } from "./SoundEffectActions";
import type { SoundEffectPreview } from "./SoundEffectPreview";

export interface SoundEffectCardProps
{
  readonly view: SoundEffectView;
  readonly preview: SoundEffectPreview;
  readonly actions: SoundEffectActions;
  readonly canExport: boolean;
}
