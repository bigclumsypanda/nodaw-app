import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";

import { FIND_SOUNDS_ABOUT_WORDS } from "../Config/FindSoundsConfig";
import type { PluginPresetMatch } from "../Interfaces/PluginPresetMatch";
import type { SoundChoiceEntryData } from "../Interfaces/SoundChoiceEntryData";
import type { SoundPresetEntryData } from "../Interfaces/SoundPresetEntryData";

export class SoundChoiceEntry
{
  static of(entry: SoundPresetEntryData | PluginPresetMatch): SoundChoiceEntryData
  {
    const articulations = entry.articulations === undefined ? {} : { articulations: entry.articulations };

    if (entry.source === "plugin") {
      const parts = [entry.plugin, entry.category ?? "", (entry.character ?? []).join(" "), entry.description ?? ""];

      const rated = entry.rated === undefined ? {} : { rated: entry.rated };

      return { id: entry.id, tier: entry.tier, source: "plugin", ...rated, about: SoundChoiceEntry.words(parts), ...articulations, ...SoundChoiceEntry.range(entry.playableRange) };
    }

    return {
      id: entry.id,
      tier: entry.tier,
      source: entry.source,
      about: SoundChoiceEntry.words([entry.description]),
      ...articulations,
      ...(entry.lanes === undefined ? {} : { lanes: entry.lanes.join(" ") }),
      ...(entry.oneShot === undefined ? {} : { oneShot: entry.oneShot }),
      ...SoundChoiceEntry.range(entry.playableRange),
      ...(entry.chain === undefined ? {} : { chain: entry.chain }),
    };
  }

  private static range(range: readonly [number, number] | undefined): Pick<SoundChoiceEntryData, "range">
  {
    return range === undefined ? {} : { range: `${MidiPitch.toAbsolute(range[0])}–${MidiPitch.toAbsolute(range[1])}` };
  }

  private static words(parts: readonly string[]): string
  {
    const words = parts.filter((part) => part.trim() !== "").join("; ").split(/\s+/u).filter((word) => word !== "");

    if (words.length <= FIND_SOUNDS_ABOUT_WORDS) {
      return words.join(" ");
    }

    return `${words.slice(0, FIND_SOUNDS_ABOUT_WORDS).join(" ").replace(/[,;:.]+$/u, "")}…`;
  }
}
