import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";
import type { DrumMap } from "@/Domain/Music/Expansion/Types/DrumLane";

import type { SoundArticulations } from "./SoundArticulations";
import type { SoundControllers } from "./SoundControllers";
import type { SoundMacroBinding } from "./SoundMacroBinding";
import type { SoundPresetRequirement } from "./SoundPresetRequirement";

export interface SoundPreset
{
  readonly id: string;
  readonly roles: readonly string[];
  readonly tags: readonly string[];
  readonly description: string;
  readonly macros: Readonly<Record<string, SoundMacroBinding>>;
  readonly instrument: InstrumentPlan;
  readonly requires?: SoundPresetRequirement;
  readonly tier?: string;
  readonly drumMap?: DrumMap;
  readonly articulations?: SoundArticulations;
  // Absent: CC11 expression and CC1 vibrato.
  readonly controllers?: SoundControllers;
  readonly chain?: string;
  readonly chainGainDb?: number;
  readonly playableRange?: readonly [number, number];
  readonly tuning?: readonly number[];
  readonly fallback?: boolean;
  readonly sample?: string;
}
