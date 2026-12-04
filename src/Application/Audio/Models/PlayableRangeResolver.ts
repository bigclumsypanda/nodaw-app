import { GENERATED_REGISTER_CLIPS } from "@/Application/Audio/Config/PlayableRangeConfig";
import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { NoteEvent, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import { resolveSoundRecipe } from "./SoundRecipeReference";

export class PlayableRangeResolver
{
  static resolve(
    input: { score: Score; performed: PerformedScore; content: ContentLookup | null; sounds: ReadonlyMap<string, string>; pluginSounds: readonly ProjectPluginSound[]; warnings: RenderPlanWarning[] },
  ): PerformedScore
  {
    const ranges = PlayableRangeResolver.ranges(input);

    if (ranges.size === 0) {
      return input.performed;
    }

    const moved = new Map<string, number>();
    const generated = new Set(input.score.clips.filter((clip) => GENERATED_REGISTER_CLIPS.has(clip.kind)).map((clip) => clip.line));
    let changed = false;

    const events = input.performed.events.map((event) => {
      const range = event.kind === "note" && event.drumLane === undefined ? ranges.get(event.source.track) : undefined;

      if (event.kind !== "note" || range === undefined) {
        return event;
      }

      const midi = PlayableRangeResolver.fold(event.midi, range.range);

      if (midi === event.midi) {
        return event;
      }

      changed = true;

      if (!generated.has(event.source.clipLine)) {
        moved.set(event.source.track, (moved.get(event.source.track) ?? 0) + 1);
      }

      return { ...event, midi } satisfies NoteEvent;
    });

    for (const [track, count] of moved) {
      const range = ranges.get(track);

      if (range !== undefined) {
        input.warnings.push({
          kind: "range",
          track,
          requested: range.sound,
          resolved: range.sound,
          reason: "out-of-range",
          message: `track \`${track}\`: ${count} note(s) lie outside the playable range of \`${range.sound}\` (MIDI ${range.range[0]}–${range.range[1]}) and play an octave inside it.`,
        });
      }
    }

    return changed ? { ...input.performed, events } : input.performed;
  }

  static of(input: { score: Score; content: ContentLookup | null; sounds: ReadonlyMap<string, string>; pluginSounds: readonly ProjectPluginSound[] }, track: string): readonly [number, number] | null
  {
    return PlayableRangeResolver.ranges(input).get(track)?.range ?? null;
  }

  static fold(midi: number, [low, high]: readonly [number, number]): number
  {
    let out = midi;

    while (out < low) {
      out += 12;
    }

    while (out > high) {
      out -= 12;
    }

    return out < low ? Math.min(high, Math.max(low, midi)) : out;
  }

  private static ranges(
    input: { score: Score; content: ContentLookup | null; sounds: ReadonlyMap<string, string>; pluginSounds: readonly ProjectPluginSound[] },
  ): Map<string, { sound: string; range: readonly [number, number] }>
  {
    const { score, content, sounds } = input;
    const ranges = new Map<string, { sound: string; range: readonly [number, number] }>();

    const add = (name: string, sound: string | null, role: string): void => {
      if (role === "drums" || resolveSoundRecipe(sound, score, sounds) !== null) {
        return;
      }

      const plugin = SCORE_PLUGIN_SOUND_REFERENCE.exec(sound ?? "");

      if (plugin !== null) {
        const range = input.pluginSounds.find((candidate) => candidate.slug === plugin[1] && candidate.name === plugin[2])?.playableRange;

        if (range !== undefined) {
          ranges.set(name, { sound: sound!, range });
        }

        return;
      }

      const preset = SoundPresetCatalog.resolveWithContent(sound, role, content).preset;

      if (preset.playableRange !== undefined) {
        ranges.set(name, { sound: preset.id, range: preset.playableRange });
      }
    };

    for (const track of score.tracks) {
      add(track.name, track.sound, track.role);
    }

    for (const layer of score.layers) {
      const parent = score.tracks.find((track) => track.name === layer.parent);

      add(layer.name, layer.sound ?? parent?.sound ?? null, parent?.role ?? "");
    }

    return ranges;
  }
}
