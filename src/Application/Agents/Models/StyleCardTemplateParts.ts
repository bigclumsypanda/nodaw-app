import type { StyleCardTemplate } from "../Interfaces/StyleCardTemplate";
import type { StyleCardTemplateTrack } from "../Interfaces/StyleCardTemplateTrack";

export class StyleCardTemplateParts
{
  static header(this: void, tempo: number, key: string, feel: StyleCardTemplate["feel"], swing = 0): Omit<StyleCardTemplate, "form" | "chords" | "tracks" | "mixProfile" | "reverb" | "clips">
  {
    return { tempo, key, meter: "4/4", swing, feel };
  }

  static track(this: void, id: string, role: StyleCardTemplateTrack["role"], sound: string, chain?: string): StyleCardTemplateTrack
  {
    return chain === undefined ? { id, role, sound } : { id, role, sound, chain };
  }
}
