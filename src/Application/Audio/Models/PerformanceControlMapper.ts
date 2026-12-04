import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { ControlEvent, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { PluginExpressionControlRules } from "@/Domain/Project/Models/PluginExpressionControlRules";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import { DECAYING_SOUND_TAGS, NO_SUSTAIN_PEDAL_TAGS, SUSTAIN_PEDAL_TAGS } from "../Config/AudioPlanConfig";
import type { PhrasingTrack } from "../Interfaces/PhrasingTrack";
import type { SoundPreset } from "../Interfaces/SoundPreset";
import { resolveSoundRecipe } from "./SoundRecipeReference";

export class PerformanceControlMapper
{
  private static readonly FINE_STEPS = 16_383;

  static resolve(input: { score: Score; performed: PerformedScore; content: ContentLookup | null; sounds: ReadonlyMap<string, string>; pluginSounds?: readonly ProjectPluginSound[] }): PerformedScore
  {
    const tracks = PerformanceControlMapper.tracks(input.score, input.content, input.sounds, input.pluginSounds ?? []);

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

    if (event.controller !== 11) {
      return [event];
    }

    const controller = track.dynamics ?? 11;

    if (track.fine === true) {
      return PerformanceControlMapper.fine(event, controller);
    }

    return controller === 11 ? [event] : [{ ...event, controller }];
  }

  private static fine(event: ControlEvent, controller: number): ControlEvent[]
  {
    const exact = event.exact ?? event.value;
    const steps = PerformanceControlMapper.FINE_STEPS;
    const wide = Math.max(0, Math.min(steps, Math.round((exact / 127) * steps)));

    return [
      { ...event, controller, value: wide >> 7 },
      { ...event, id: `${event.id}:lsb`, controller: controller + PluginExpressionControlRules.LSB_OFFSET, value: wide & 127 },
    ];
  }

  static hasSustainPedal(preset: SoundPreset): boolean
  {
    return preset.tags.some((tag) => SUSTAIN_PEDAL_TAGS.includes(tag)) && !preset.tags.some((tag) => NO_SUSTAIN_PEDAL_TAGS.includes(tag));
  }

  private static tracks(score: Score, content: ContentLookup | null, sounds: ReadonlyMap<string, string>, pluginSounds: readonly ProjectPluginSound[]): Map<string, PhrasingTrack>
  {
    const tracks = new Map<string, PhrasingTrack>();

    const add = (name: string, sound: string | null, role: string): void => {
      const plugin = SCORE_PLUGIN_SOUND_REFERENCE.exec(sound ?? "");

      if (plugin !== null || sound?.startsWith("plugin/") === true) {
        const expression = plugin === null ? undefined : pluginSounds.find((entry) => entry.slug === plugin[1] && entry.name === plugin[2])?.expression;

        tracks.set(name, { pedal: true, decays: false, dynamics: expression?.cc ?? null, vibrato: null, fine: expression?.fine === true });

        return;
      }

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
