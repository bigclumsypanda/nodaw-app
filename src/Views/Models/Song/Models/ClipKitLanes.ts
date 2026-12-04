import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { DRUM_LANES } from "@/Domain/Music/Expansion/Config/DrumLanes";
import type { DrumMap } from "@/Domain/Music/Expansion/Types/DrumLane";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class ClipKitLanes
{
  static of(score: Score, track: string, content: ContentLookup | null): readonly string[] | null
  {
    const map = ClipKitLanes.drumMap(score, track, content);

    return map === null ? null : Object.keys(map);
  }

  static pitches(score: Score, track: string, content: ContentLookup | null): ReadonlyMap<string, number>
  {
    const map = ClipKitLanes.drumMap(score, track, content);
    const noteOf = (lane: string): number | undefined => map?.[lane]?.notes[0];

    return new Map(
      Object.entries(DRUM_LANES).map(([lane, spec]) => {
        const own = noteOf(spec.playsAs ?? lane);
        const substitute = spec.substitutes.map(noteOf).find((note) => note !== undefined);

        return [lane, own ?? substitute ?? spec.gm];
      }),
    );
  }

  private static drumMap(score: Score, track: string, content: ContentLookup | null): DrumMap | null
  {
    const definition = score.tracks.find((entry) => entry.name === track);
    const layer = score.layers.find((entry) => entry.name === track);
    const parent = layer === undefined ? undefined : score.tracks.find((entry) => entry.name === layer.parent);
    const owner = definition ?? parent;

    if (owner === undefined) {
      return null;
    }

    return SoundPresetCatalog.resolveWithContent(layer?.sound ?? owner.sound, owner.role, content).preset.drumMap ?? null;
  }
}
