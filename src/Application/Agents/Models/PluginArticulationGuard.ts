import { ARTICULATION_SHAPES } from "@/Domain/Music/Expansion/Config/ArticulationShapes";
import { PLAYING_TECHNIQUES } from "@/Domain/Music/Expansion/Config/PlayingTechniques";
import { SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { NotAppliedReport } from "./NotAppliedReport";

export class PluginArticulationGuard
{
  static filter(score: Score, sounds: readonly ProjectPluginSound[], commands: readonly ScoreCommand[]): { readonly commands: ScoreCommand[]; readonly rejected: string[] }
  {
    const trackSounds = new Map<string, string | null>(score.tracks.map((track) => [track.name, track.sound]));

    for (const layer of score.layers) {
      trackSounds.set(layer.name, layer.sound ?? trackSounds.get(layer.parent) ?? null);
    }

    const aliases = new Map(score.plugins.map((plugin) => [plugin.slug, plugin.id]));
    const kept: ScoreCommand[] = [];
    const rejected: string[] = [];

    for (const command of commands) {
      if (command.kind === "setPlugin") {
        aliases.set(command.slug, command.id);
      }

      if (command.kind === "setTrack" && command.sound !== undefined) {
        trackSounds.set(command.track, command.sound);
      }

      if (command.kind === "setLayer") {
        trackSounds.set(command.name, command.sound ?? trackSounds.get(command.parent) ?? null);
      }

      const track = PluginArticulationGuard.track(command);
      const map = track === null ? null : PluginArticulationGuard.map(trackSounds.get(track) ?? null, aliases, sounds);
      const missing = map === null ? [] : PluginArticulationGuard.named(command).filter((name) => !Object.hasOwn(map.articulations, name));

      if (map === null || missing.length === 0) {
        kept.push(command);
        continue;
      }

      const known = Object.keys(map.articulations).map((name) => `\`${name}\``).join(", ");

      rejected.push(
        `${NotAppliedReport.label(command)}: its plugin sound ${trackSounds.get(track ?? "") ?? ""} maps no ${missing.map((name) => `\`${name}\``).join(", ")} (it maps ${
          known === "" ? "none" : known
        }); use one of those`,
      );
    }

    return { commands: kept, rejected };
  }

  private static track(command: ScoreCommand): string | null
  {
    if (command.kind === "setTrack") {
      return command.track;
    }

    return command.kind === "setClip" ? command.address.track : null;
  }

  private static named(command: ScoreCommand): string[]
  {
    const techniques: readonly string[] = PLAYING_TECHNIQUES;
    const mapped = (name: string): boolean => techniques.includes(name) && name !== "slide" && !Object.hasOwn(ARTICULATION_SHAPES, name);

    if (command.kind === "setTrack") {
      return typeof command.articulation === "string" && mapped(command.articulation) ? [command.articulation] : [];
    }

    if (command.kind !== "setClip") {
      return [];
    }

    const pattern = command.patch.pattern ?? "";
    const suffixes = [...pattern.matchAll(/:([a-z][a-z-]*)/gu)].map((match) => match[1] ?? "");
    const clip = command.patch.params?.["articulation"];

    return [...new Set([...suffixes, ...(typeof clip === "string" ? [clip] : [])])].filter(mapped);
  }

  private static map(sound: string | null, aliases: ReadonlyMap<string, string>, sounds: readonly ProjectPluginSound[]): PluginArticulationMap | null
  {
    const match = sound === null ? null : SCORE_PLUGIN_SOUND_REFERENCE.exec(sound);

    if (match === null) {
      return null;
    }

    return sounds.find((candidate) => candidate.slug === match[1] && candidate.name === match[2] && candidate.pluginId === aliases.get(match[1] ?? ""))?.articulations ?? null;
  }
}
