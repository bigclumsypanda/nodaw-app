import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { TrackArticulations } from "../Types/TrackArticulations";

export class ClipArticulations
{
  static of(score: Score, track: string, content: ContentLookup | null): TrackArticulations | null
  {
    const definition = score.tracks.find((entry) => entry.name === track);
    const layer = score.layers.find((entry) => entry.name === track);
    const parent = layer === undefined ? undefined : score.tracks.find((entry) => entry.name === layer.parent);
    const owner = definition ?? parent;

    if (owner === undefined) {
      return null;
    }

    const articulations = SoundPresetCatalog.resolveWithContent(layer?.sound ?? owner.sound, owner.role, content).preset.articulations;

    if (articulations === undefined) {
      return null;
    }

    return { names: Object.keys(articulations.forms), trackDefault: owner.articulation ?? articulations.defaultName };
  }
}
