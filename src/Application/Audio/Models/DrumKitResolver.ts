import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { DRUM_LANES, GM_DRUM_ALIASES } from "@/Domain/Music/Expansion/Config/DrumLanes";
import { DeterministicRandom } from "@/Domain/Music/Expansion/Models/DeterministicRandom";
import type { DrumMap, DrumMapEntry } from "@/Domain/Music/Expansion/Types/DrumLane";
import type { ControlEvent, NoteEvent, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { DrumKitBinding } from "../Interfaces/DrumKitBinding";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import { resolveSoundRecipe } from "./SoundRecipeReference";

export class DrumKitResolver
{
  private static readonly LANE_BY_NOTE: ReadonlyMap<number, string> = DrumKitResolver.laneByNote();

  static resolve(input: { score: Score; performed: PerformedScore; content: ContentLookup | null; sounds: ReadonlyMap<string, string>; warnings: RenderPlanWarning[] }): PerformedScore
  {
    const kits = DrumKitResolver.kits(input.score, input.content, input.sounds);

    if (kits.size === 0) {
      return input.performed;
    }

    const reported = new Set<string>();

    const report = (key: string, warning: RenderPlanWarning): void => {
      if (!reported.has(key)) {
        reported.add(key);
        input.warnings.push(warning);
      }
    };

    const events = input.performed.events.flatMap((event) => {
      const kit = event.kind === "note" ? kits.get(event.source.track) : undefined;

      if (event.kind !== "note" || kit === undefined) {
        return [event];
      }

      const track = event.source.track;
      const lane = event.drumLane ?? (kit.readsGm ? DrumKitResolver.LANE_BY_NOTE.get(event.midi) : undefined);

      if (lane === undefined && !kit.readsGm && !kit.standIn) {
        report(`${track}:melodic`, DrumKitResolver.melodicWarning(track, kit.sound));
      }

      if (lane === undefined && kit.readsGm && !kit.standIn) {
        report(`${track}:note:${event.midi}`, DrumKitResolver.unmappedWarning(track, kit.sound, event.midi));
      }

      if (lane === undefined) {
        return [event];
      }

      const played = DrumKitResolver.play(kit.map, lane);

      if (played.lane !== lane && played.warn) {
        report(`${track}:${lane}`, DrumKitResolver.laneWarning(track, kit.sound, lane, played.lane));
      }

      if (played.entry === null) {
        return [];
      }

      return [...DrumKitResolver.controls(played.entry, event), { ...event, midi: DrumKitResolver.pick(played.entry.notes, event) }];
    });

    return { ...input.performed, events };
  }

  private static kits(score: Score, content: ContentLookup | null, sounds: ReadonlyMap<string, string>): Map<string, DrumKitBinding>
  {
    const kits = new Map<string, DrumKitBinding>();

    const add = (name: string, sound: string | null, role: string): void => {
      if (resolveSoundRecipe(sound, score, sounds) !== null) {
        return;
      }

      const resolution = SoundPresetCatalog.resolveWithContent(sound, role, content);
      const preset = resolution.preset;

      if (preset.drumMap !== undefined) {
        kits.set(name, { sound: preset.id, map: preset.drumMap, readsGm: role === "drums", standIn: resolution.substitution !== null });
      }
    };

    for (const track of score.tracks) {
      add(track.name, track.sound, track.role);
    }

    for (const layer of score.layers) {
      const parent = score.tracks.find((track) => track.name === layer.parent);

      add(layer.name, layer.sound ?? parent?.sound ?? null, parent?.role ?? "");
    }

    return kits;
  }

  private static play(map: DrumMap, lane: string): { lane: string | null; entry: DrumMapEntry | null; warn: boolean }
  {
    const usable = (name: string | undefined): DrumMapEntry | null => {
      const entry = name === undefined ? undefined : map[name];

      return entry !== undefined && entry.notes.length > 0 ? entry : null;
    };

    const spec = DRUM_LANES[lane];
    const own = usable(lane);
    const playsAs = usable(spec?.playsAs);

    if (own !== null) {
      return { lane, entry: own, warn: false };
    }

    if (spec?.playsAs !== undefined && playsAs !== null) {
      return { lane: spec.playsAs, entry: playsAs, warn: false };
    }

    for (const substitute of spec?.substitutes ?? []) {
      const entry = usable(substitute);

      if (entry !== null) {
        return { lane: substitute, entry, warn: true };
      }
    }

    return { lane: null, entry: null, warn: true };
  }

  private static controls(entry: DrumMapEntry, event: NoteEvent): ControlEvent[]
  {
    return Object.entries(entry.cc ?? {}).map(([controller, value]) => ({
      kind: "cc",
      id: `${event.id}:cc${controller}`,
      controller: Number(controller),
      value,
      onsetTick: event.onsetTick,
      source: event.source,
    }));
  }

  private static pick(notes: readonly number[], event: NoteEvent): number
  {
    const index = Math.floor(DeterministicRandom.valueForKey(`${event.randomKey}:kit`) * notes.length);

    return notes[Math.min(notes.length - 1, index)] ?? notes[0] ?? event.midi;
  }

  private static laneWarning(track: string, sound: string, lane: string, substitute: string | null): RenderPlanWarning
  {
    const outcome = substitute === null ? "those hits are silent" : `playing \`${substitute}\` instead`;

    return {
      kind: "drumLane",
      track,
      requested: lane,
      resolved: substitute ?? "",
      reason: "missing-drum-lane",
      message: `track \`${track}\`: kit \`${sound}\` has no \`${lane}\` lane; ${outcome}.`,
    };
  }

  private static unmappedWarning(track: string, sound: string, note: number): RenderPlanWarning
  {
    return {
      kind: "drumLane",
      track,
      requested: String(note),
      resolved: String(note),
      reason: "unmapped-drum-note",
      message: `track \`${track}\`: note ${note} is no drum lane; kit \`${sound}\` plays it as written and may stay silent.`,
    };
  }

  private static melodicWarning(track: string, sound: string): RenderPlanWarning
  {
    return {
      kind: "drumLane",
      track,
      requested: sound,
      resolved: sound,
      reason: "kit-on-melodic-part",
      message: `track \`${track}\` is not a drums part but uses kit \`${sound}\`; its notes play as written. Give it a melodic sound or role=drums.`,
    };
  }

  private static laneByNote(): Map<number, string>
  {
    const lanes = new Map<number, string>();

    for (const [lane, spec] of Object.entries(DRUM_LANES)) {
      if (spec.playsAs === undefined && !lanes.has(spec.gm)) {
        lanes.set(spec.gm, lane);
      }
    }

    for (const [note, lane] of Object.entries(GM_DRUM_ALIASES)) {
      lanes.set(Number(note), lane);
    }

    return lanes;
  }
}
