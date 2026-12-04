import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";
import type { NoteEvent, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import { ARTICULATION_FALLBACKS } from "../Config/AudioPlanConfig";
import type { NoteArticulationPlay } from "../Interfaces/NoteArticulationPlay";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";

export class PluginArticulationResolver
{
  static resolve(
    input: { score: Score; performed: PerformedScore; sounds: readonly ProjectPluginSound[]; tracks: TrackPlan[]; warnings: RenderPlanWarning[] },
  ): ReadonlyMap<string, NoteArticulationPlay>
  {
    const maps = PluginArticulationResolver.maps(input);
    const plays = new Map<string, NoteArticulationPlay>();
    const reported = new Set<string>();

    for (const event of input.performed.events) {
      const bound = event.kind === "note" ? maps.get(event.source.track) : undefined;

      if (event.kind !== "note" || bound === undefined) {
        continue;
      }

      const name = PluginArticulationResolver.choose(event, bound, (requested) => {
        if (!reported.has(`${event.source.track}:${requested}`)) {
          reported.add(`${event.source.track}:${requested}`);
          input.warnings.push(PluginArticulationResolver.unknownWarning(event.source.track, bound, requested));
        }
      });

      if (name === null) {
        continue;
      }

      const outputs = bound.map.articulations[name]?.outputs ?? [];
      const switches = outputs.filter((output) => output.type !== "route");

      plays.set(event.id, {
        name,
        layer: Object.keys(bound.map.articulations).indexOf(name),
        switchTo: switches.length === 0 ? null : { keyswitch: null, cc: null, plugin: switches },
      });
    }

    for (const [track, bound] of maps) {
      const plan = input.tracks.find((entry) => entry.id === track);

      PluginArticulationResolver.applyChannels(plan, bound.map);
      PluginArticulationResolver.applyLatching(plan, bound.map);
    }

    return plays;
  }

  private static maps(input: { score: Score; sounds: readonly ProjectPluginSound[]; tracks: readonly TrackPlan[] }): Map<string, { sound: string; map: PluginArticulationMap; track: string | null }>
  {
    const maps = new Map<string, { sound: string; map: PluginArticulationMap; track: string | null }>();

    const add = (name: string, sound: string | null, trackArticulation: string | null): void => {
      const match = sound === null ? null : SCORE_PLUGIN_SOUND_REFERENCE.exec(sound);
      const pluginId = input.score.plugins.find((plugin) => plugin.slug === match?.[1])?.id;
      const found = input.sounds.find((candidate) => candidate.slug === match?.[1] && candidate.name === match?.[2] && candidate.pluginId === pluginId);
      const playing = input.tracks.find((plan) => plan.id === name)?.instrument.kind === "clap";

      if (found?.articulations !== null && found?.articulations !== undefined && playing && sound !== null) {
        maps.set(name, { sound, map: found.articulations, track: trackArticulation });
      }
    };

    for (const track of input.score.tracks) {
      add(track.name, track.sound, track.articulation);
    }

    for (const layer of input.score.layers) {
      const parent = input.score.tracks.find((track) => track.name === layer.parent);

      add(layer.name, layer.sound ?? parent?.sound ?? null, parent?.articulation ?? null);
    }

    return maps;
  }

  private static choose(note: NoteEvent, bound: { map: PluginArticulationMap; track: string | null }, report: (requested: string) => void): string | null
  {
    const known = bound.map.articulations;
    const noteForms = note.articulation === null ? [] : [note.articulation, ...(ARTICULATION_FALLBACKS[note.articulation] ?? [])];

    const requests: ReadonlyArray<readonly [string | undefined | null, boolean]> = [
      [note.technique, note.technique !== "slide"],
      ...noteForms.map((name) => [name, false] as const),
      [bound.track, true],
    ];

    for (const [requested, reportsMissing] of requests) {
      if (requested === undefined || requested === null) {
        continue;
      }

      if (Object.hasOwn(known, requested)) {
        return requested;
      }

      if (reportsMissing) {
        report(requested);
      }
    }

    return bound.map.defaultName;
  }

  private static applyChannels(plan: TrackPlan | undefined, map: PluginArticulationMap): void
  {
    const channels = Object.values(map.articulations).map((articulation) => articulation.outputs.find((output) => output.type === "route")?.channel ?? 0);

    if (plan === undefined || channels.every((channel) => channel === 0) || typeof plan.instrument.params !== "object" || plan.instrument.params === null) {
      return;
    }

    plan.instrument.params = { ...(plan.instrument.params as Record<string, unknown>), noteChannels: channels };
  }

  private static applyLatching(plan: TrackPlan | undefined, map: PluginArticulationMap): void
  {
    const switches = Object.values(map.articulations).some((articulation) => articulation.outputs.some((output) => output.type !== "route"));

    if (plan === undefined || !switches || typeof plan.instrument.params !== "object" || plan.instrument.params === null) {
      return;
    }

    plan.instrument.params = { ...(plan.instrument.params as Record<string, unknown>), latching: true };
  }

  private static unknownWarning(track: string, bound: { sound: string; map: PluginArticulationMap }, requested: string): RenderPlanWarning
  {
    const known = Object.keys(bound.map.articulations).map((name) => `\`${name}\``).join(", ");

    return {
      kind: "articulation",
      track,
      requested,
      resolved: bound.map.defaultName ?? "",
      reason: "unknown-articulation",
      message: `track \`${track}\`: plugin sound \`${bound.sound}\` maps no \`${requested}\` articulation (it maps ${known}); those notes play another one.`,
    };
  }
}
