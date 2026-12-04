import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { SoundSwapOption } from "@/Application/Audio/Interfaces/SoundSwapOption";
import { SoundShelfSorter } from "@/Application/Audio/Models/SoundShelfSorter";
import { SoundSwapModel } from "@/Application/Audio/Models/SoundSwapModel";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

import type { RankedSoundCandidate } from "../Interfaces/RankedSoundCandidate";
import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";
import type { MusicToolContext } from "./MusicToolContext";
import { SoundQualitySearch } from "./SoundQualitySearch";

export class SoundAlternatives
{
  private static readonly PLUGINS = 4;

  static report(context: MusicToolContext, track: string, limit: number): NoDawToolOutcome
  {
    const snapshot = context.snapshot();

    if (!snapshot.ok) {
      return { ok: false, error: snapshot.error };
    }

    const score = ScoreParser.parse({ text: snapshot.score });
    const content = context.contentLibrary();
    const playing = SoundSwapModel.describe(score, track, content);
    const target = SoundSwapModel.target(score, track);

    if (playing === null || target === null) {
      return { ok: false, error: `No track or layer \`${track}\`; get_song lists them.` };
    }

    const view = SoundSwapModel.build({ score, performed: ExpansionEngine.expand(score), track, content });
    const preset = SoundPresetCatalog.resolveWithContent(target.sound, target.role, content).preset;
    const plugins = view.kit ? [] : SoundQualitySearch.search(context, { text: "", role: target.role, source: "plugin", limit: SoundAlternatives.PLUGINS }).map((candidate) => candidate.entry);

    return {
      ok: true,
      summary: `${track} plays ${playing.name}; ${Math.min(view.similar.length, limit)} similar sounds, ${Math.min(view.sameRole.length, limit)} more for its role${
        plugins.length === 0 ? "" : `, ${plugins.length} plugin presets`
      }.`,
      data: {
        track,
        playing: { id: preset.id, name: playing.name, source: playing.source, shelf: SoundShelfSorter.path(preset) },
        similar: view.similar.slice(0, limit).map((option) => SoundAlternatives.compact(option)),
        sameRole: view.sameRole.slice(0, limit).map((option) => SoundAlternatives.compact(option)),
        ...(plugins.length === 0 ? {} : { plugins: plugins.map((match) => SoundAlternatives.plugin(match)) }),
        guidance:
          "similar: the same kind of instrument; sameRole: other sounds for this role; plugins: the user's plugin sounds for this role in quality order (a prepared one or a plugin known for this instrument usually beats the library); outOfRange: the track plays notes the recording lacks. Browse the playing sound's shelf for its neighbors. Switch with set_sound and listen before keeping it.",
      },
    };
  }

  private static plugin(entry: RankedSoundCandidate["entry"]): Record<string, unknown>
  {
    if (entry.source !== "plugin") {
      return { id: entry.id, tier: entry.tier };
    }

    return { id: entry.id, tier: entry.tier, plugin: entry.plugin, category: entry.category, description: entry.description };
  }

  private static compact(option: SoundSwapOption): Record<string, unknown>
  {
    return {
      id: option.id,
      name: option.name,
      source: option.source,
      ...(option.pack === null ? {} : { pack: option.pack }),
      ...(option.outOfRange === null ? {} : { outOfRange: option.outOfRange }),
    };
  }
}
