import type { SoundSubstitutionReason } from "./SoundSubstitution";

export interface RenderPlanWarning
{
  readonly kind: "soundSubstitution" | "drumLane" | "articulation" | "chain" | "range" | "pack" | "plugin" | "take" | "gear" | "fx";
  readonly track: string;
  readonly requested: string;
  readonly resolved: string;
  readonly reason: SoundSubstitutionReason;
  readonly message: string;
  readonly pluginId?: string;
}
