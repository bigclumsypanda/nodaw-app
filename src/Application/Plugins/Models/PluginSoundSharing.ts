import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import { ScorePluginUse } from "@/Domain/Music/Score/Models/ScorePluginUse";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import { PluginPresetAssigner } from "./PluginPresetAssigner";

export class PluginSoundSharing
{
  static places(project: Pick<ProjectFile, "songs">, active: { readonly id: string; readonly score: Pick<Score, "tracks" | "layers" | "effects"> }, reference: string): number
  {
    const scores = project.songs.map((song) => (song.id === active.id ? active.score : ScoreParseMemo.parse(song.score)));

    return scores.flatMap((score) => ScorePluginUse.references(score)).filter((entry) => entry === reference).length;
  }

  static copy(project: Pick<ProjectFile, "pluginSounds">, sound: ProjectPluginSound): ProjectPluginSound
  {
    const names = new Set(project.pluginSounds.filter((entry) => entry.slug === sound.slug).map((entry) => entry.name));

    return { ...sound, name: PluginPresetAssigner.free(sound.name, names) };
  }
}
