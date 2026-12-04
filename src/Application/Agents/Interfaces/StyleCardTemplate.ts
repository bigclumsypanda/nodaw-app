import type { ReverbSpace } from "@/Application/Audio/Types/ReverbSpace";

import type { StyleCardTemplateTrack } from "./StyleCardTemplateTrack";

export interface StyleCardTemplate
{
  readonly tempo: number;
  readonly key: string;
  readonly meter: string;
  readonly swing: number;
  readonly feel: { readonly name: string; readonly amount: number | null };
  readonly form: readonly string[];
  readonly chords: Readonly<Record<string, string>>;
  readonly tracks: readonly StyleCardTemplateTrack[];
  readonly mixProfile: string;
  readonly reverb: ReverbSpace;
  readonly clips: readonly string[];
}
