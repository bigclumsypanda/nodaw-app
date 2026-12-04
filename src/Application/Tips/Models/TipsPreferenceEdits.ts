import type { TipsPreference } from "@/Application/Preferences/Interfaces/TipsPreference";

import type { TipId } from "../Types/TipId";

export class TipsPreferenceEdits
{
  static shown(preference: TipsPreference, tip: TipId): TipsPreference
  {
    return { ...preference, shown: { ...preference.shown, [tip]: (preference.shown[tip] ?? 0) + 1 } };
  }

  static hidden(preference: TipsPreference, tip: TipId): TipsPreference
  {
    return preference.hidden.includes(tip) ? preference : { ...preference, hidden: [...preference.hidden, tip] };
  }

  static followed(preference: TipsPreference, tip: TipId): TipsPreference
  {
    return preference.followed.includes(tip) ? preference : { ...preference, followed: [...preference.followed, tip] };
  }

  static turn(preference: TipsPreference): TipsPreference
  {
    return { ...preference, turns: preference.turns + 1 };
  }

  static enabled(preference: TipsPreference, enabled: boolean): TipsPreference
  {
    return { ...preference, enabled };
  }

  static reset(preference: TipsPreference): TipsPreference
  {
    return { ...preference, hidden: [], followed: [], shown: {} };
  }

  static used(preference: TipsPreference): boolean
  {
    return preference.hidden.length > 0 || preference.followed.length > 0 || Object.keys(preference.shown).length > 0;
  }
}
