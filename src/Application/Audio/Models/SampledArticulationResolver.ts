import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { NoteEvent, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { ARTICULATION_FALLBACKS, MAX_ARTICULATION_LAYER_GAIN_DB } from "../Config/AudioPlanConfig";
import { REVERSE_TECHNIQUE } from "../Config/ReverseTechniqueConfig";
import type { ArticulationBinding } from "../Interfaces/ArticulationBinding";
import type { NoteArticulationPlay } from "../Interfaces/NoteArticulationPlay";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { SfizzLayerChoice } from "../Interfaces/SfizzLayerChoice";
import { PackGainSplit } from "./PackGainSplit";
import { ReverseTechnique } from "./ReverseTechnique";
import { resolveSoundRecipe } from "./SoundRecipeReference";

export class SampledArticulationResolver
{
  static resolve(
    input: { score: Score; performed: PerformedScore; content: ContentLookup | null; sounds: ReadonlyMap<string, string>; tracks: TrackPlan[]; warnings: RenderPlanWarning[] },
  ): ReadonlyMap<string, NoteArticulationPlay>
  {
    const own = new Set(input.tracks.filter((plan) => ["clap", "stem", "clip", "vinyl"].includes(plan.instrument.kind)).map((plan) => plan.id));
    const bindings = new Map([...SampledArticulationResolver.bindings(input.score, input.content, input.sounds)].filter(([track]) => !own.has(track)));
    const plays = new Map<string, NoteArticulationPlay>();
    const layersByTrack = new Map<string, SfizzLayerChoice[]>();
    const reported = new Set<string>();

    const layerIndex = (track: string, layer: SfizzLayerChoice, base: SfizzLayerChoice): number => {
      const layers = layersByTrack.get(track) ?? (layer.reverse ? [base] : []);
      let index = layers.findIndex((candidate) => candidate.path === layer.path && candidate.reverse === layer.reverse);

      if (index === -1) {
        index = layers.push(layer) - 1;
      }

      layersByTrack.set(track, layers);

      return index;
    };

    const report = (track: string, binding: ArticulationBinding, requested: string): void => {
      if (!reported.has(`${track}:${requested}`)) {
        reported.add(`${track}:${requested}`);
        input.warnings.push(SampledArticulationResolver.unknownWarning(track, binding, requested));
      }
    };

    for (const event of input.performed.events) {
      if (event.kind !== "note" || own.has(event.source.track)) {
        continue;
      }

      const track = event.source.track;
      const binding = bindings.get(track);
      const base = ReverseTechnique.baseLayer(input.tracks, track, binding);

      if (ReverseTechnique.reversed(event, binding, input.score, track)) {
        if (base === null) {
          ReverseTechnique.report(track, reported, input.warnings);
          continue;
        }

        plays.set(event.id, { name: "reverse", layer: layerIndex(track, { ...base, reverse: true }, base), switchTo: null });
        continue;
      }

      if (binding === undefined || base === null) {
        continue;
      }

      const name = SampledArticulationResolver.choose(event, binding, (requested) => report(track, binding, requested));
      const form = binding.articulations.forms[name];
      const layer = form?.layer ?? { path: binding.path, gainDb: binding.gainDb };
      const index = layerIndex(track, { path: layer.path, gainDb: layer.gainDb, reverse: false }, base);
      const switches = form !== undefined && (form.keyswitch !== null || form.cc !== null);

      plays.set(event.id, { name, layer: index, switchTo: switches ? { keyswitch: form.keyswitch, cc: form.cc } : null });
    }

    for (const [track, layers] of layersByTrack) {
      const plan = input.tracks.find((candidate) => candidate.id === track);

      if (plan !== undefined) {
        SampledArticulationResolver.applyLayers(plan, layers, bindings.get(track)?.gainDb ?? 0);
      }
    }

    SampledArticulationResolver.reportTracksWithoutArticulations(input.score, bindings, input.content, input.sounds, input.warnings);

    return plays;
  }

  private static choose(note: NoteEvent, binding: ArticulationBinding, report: (requested: string) => void): string
  {
    const forms = binding.articulations.forms;
    const noteForms = note.articulation === null ? [] : [note.articulation, ...(ARTICULATION_FALLBACKS[note.articulation] ?? [])];

    const requests: ReadonlyArray<readonly [string | undefined | null, boolean]> = [
      [note.technique, note.technique !== "slide"],
      ...noteForms.map((name) => [name, false] as const),
      [binding.trackArticulation, true],
    ];

    for (const [requested, reportsMissing] of requests) {
      if (requested === undefined || requested === null) {
        continue;
      }

      if (Object.hasOwn(forms, requested)) {
        return requested;
      }

      if (reportsMissing) {
        report(requested);
      }
    }

    return binding.articulations.defaultName;
  }

  private static applyLayers(plan: TrackPlan, layers: readonly SfizzLayerChoice[], instrumentGainDb: number): void
  {
    const [first, ...rest] = layers;

    if (first === undefined || typeof plan.instrument.params !== "object" || plan.instrument.params === null) {
      return;
    }

    const bound = MAX_ARTICULATION_LAYER_GAIN_DB;

    plan.instrument.params = {
      ...(plan.instrument.params as Record<string, unknown>),
      path: first.path,
      ...(rest.length === 0 ? {} : { layers: rest.map((layer) => SampledArticulationResolver.layerParams(layer, first, bound)) }),
    };

    plan.gainDb = PackGainSplit.apply(plan.instrument, plan.gainDb, first.gainDb - instrumentGainDb);
  }

  private static layerParams(layer: SfizzLayerChoice, first: SfizzLayerChoice, bound: number): { path: string; gainDb: number; reverse?: true }
  {
    const gainDb = Math.max(-bound, Math.min(bound, layer.gainDb - first.gainDb));

    return layer.reverse ? { path: layer.path, gainDb, reverse: true } : { path: layer.path, gainDb };
  }

  private static bindings(score: Score, content: ContentLookup | null, sounds: ReadonlyMap<string, string>): Map<string, ArticulationBinding>
  {
    const bindings = new Map<string, ArticulationBinding>();

    const add = (name: string, sound: string | null, role: string, trackArticulation: string | null): void => {
      if (resolveSoundRecipe(sound, score, sounds) !== null) {
        return;
      }

      const resolution = SoundPresetCatalog.resolveWithContent(sound, role, content);
      const articulations = resolution.preset.articulations;

      if (articulations !== undefined && resolution.path !== null) {
        bindings.set(name, { sound: resolution.preset.id, articulations, path: resolution.path, gainDb: resolution.gainDb, trackArticulation });
      }
    };

    for (const track of score.tracks) {
      add(track.name, track.sound, track.role, track.articulation);
    }

    for (const layer of score.layers) {
      const parent = score.tracks.find((track) => track.name === layer.parent);

      add(layer.name, layer.sound ?? parent?.sound ?? null, parent?.role ?? "", layer.articulation ?? parent?.articulation ?? null);
    }

    return bindings;
  }

  private static reportTracksWithoutArticulations(
    score: Score,
    bindings: ReadonlyMap<string, ArticulationBinding>,
    content: ContentLookup | null,
    sounds: ReadonlyMap<string, string>,
    warnings: RenderPlanWarning[],
  ): void
  {
    for (const track of score.tracks) {
      if (track.articulation === null || track.articulation === REVERSE_TECHNIQUE || bindings.has(track.name) || resolveSoundRecipe(track.sound, score, sounds) !== null) {
        continue;
      }

      const resolution = SoundPresetCatalog.resolveWithContent(track.sound, track.role, content);

      if (resolution.substitution !== null) {
        continue;
      }

      const sound = resolution.preset.id;

      warnings.push({
        kind: "articulation",
        track: track.name,
        requested: track.articulation,
        resolved: "",
        reason: "unknown-articulation",
        message: `track \`${track.name}\`: sound \`${sound}\` has no switchable articulations; \`articulation=${track.articulation}\` is ignored.`,
      });
    }
  }

  private static unknownWarning(track: string, binding: ArticulationBinding, requested: string): RenderPlanWarning
  {
    const known = Object.keys(binding.articulations.forms).map((name) => `\`${name}\``).join(", ");

    return {
      kind: "articulation",
      track,
      requested,
      resolved: binding.articulations.defaultName,
      reason: "unknown-articulation",
      message: `track \`${track}\`: sound \`${binding.sound}\` has no \`${requested}\` articulation (it has ${known}); those notes play another one.`,
    };
  }
}
