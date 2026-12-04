import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { ControlEvent, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { DECAYING_SOUND_TAGS, NO_SUSTAIN_PEDAL_TAGS, SUSTAIN_PEDAL_TAGS } from "../Config/AudioPlanConfig";
import type { PhrasingTrack } from "../Interfaces/PhrasingTrack";
import type { SoundPreset } from "../Interfaces/SoundPreset";
import { resolveSoundRecipe } from "./SoundRecipeReference";

export class PerformanceControlMapper
{
  static resolve(input: { score: Score; performed: PerformedScore; content: ContentLookup | null; sounds: ReadonlyMap<string, string> }): PerformedScore
  {
    const tracks = PerformanceControlMapper.tracks(input.score, input.content, input.sounds);

    const events = input.performed.events.flatMap((event) => {
      const track = event.kind === "cc" ? tracks.get(event.source.track) : undefined;

      if (event.kind !== "cc" || track === undefined) {
        return [event];
      }

      return PerformanceControlMapper.route(event, track);
    });

    return events.length === input.performed.events.length && events.every((event, index) => event === input.performed.events[index]) ? input.performed : { ...input.performed, events };
  }

  private static route(event: ControlEvent, track: PhrasingTrack): ControlEvent[]
  {
    const swellCurve = event.controller === 11 || event.controller === 1;
    const unpedalled = event.controller === 64 && !track.pedal;

    if (unpedalled || (swellCurve && track.decays)) {
      return [];
    }

    if (event.controller === 1 && track.vibrato !== null) {
      return [{ ...event, controller: track.vibrato }];
    }

    if (event.controller === 1 && track.dynamics === 1) {
      return [];
    }

    return event.controller === 11 && track.dynamics !== null ? [{ ...event, controller: track.dynamics }] : [event];
  }

  static hasSustainPedal(preset: SoundPreset): boolean
  {
    return preset.tags.some((tag) => SUSTAIN_PEDAL_TAGS.includes(tag)) && !preset.tags.some((tag) => NO_SUSTAIN_PEDAL_TAGS.includes(tag));
  }

  private static tracks(score: Score, content: ContentLookup | null, sounds: ReadonlyMap<string, string>): Map<string, PhrasingTrack>
  {
    const tracks = new Map<string, PhrasingTrack>();

    const add = (name: string, sound: string | null, role: string): void => {
      if (resolveSoundRecipe(sound, score, sounds) !== null) {
        tracks.set(name, { pedal: true, decays: false, dynamics: null, vibrato: null });

        return;
      }

      const preset = SoundPresetCatalog.resolveWithContent(sound, role, content).preset;

      tracks.set(name, {
        pedal: PerformanceControlMapper.hasSustainPedal(preset),
        decays: preset.tags.some((tag) => DECAYING_SOUND_TAGS.includes(tag)),
        dynamics: preset.controllers?.dynamics ?? null,
        vibrato: preset.controllers?.vibrato ?? null,
      });
    };

    for (const track of score.tracks) {
      add(track.name, track.sound, track.role);
    }

    for (const layer of score.layers) {
      const parent = score.tracks.find((track) => track.name === layer.parent);

      add(layer.name, layer.sound ?? parent?.sound ?? null, parent?.role ?? "");
    }

    return tracks;
  }
}
