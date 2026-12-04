import type { TipsPreference } from "@/Application/Preferences/Interfaces/TipsPreference";
import type { TipDefinition } from "@/Application/Tips/Interfaces/TipDefinition";
import type { TipCoach } from "@/Application/Tips/Models/TipCoach";
import type { TipId } from "@/Application/Tips/Types/TipId";

export interface TipSchedulerInput
{
  readonly coach: TipCoach;
  readonly active: boolean;
  readonly preference: () => TipsPreference;
  readonly quiet: () => boolean;
  readonly onShown: (tip: TipId) => void;
  readonly onFollowed: (tip: TipDefinition) => void;
}
