import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { TrackSoundView } from "../Types/TrackSoundView";

export class TrackSoundResolver
{
  static resolve(score: Score, name: string | null): TrackSoundView | null
  {
    if (name === null) {
      return null;
    }

    const track = score.tracks.find((candidate) => candidate.name === name);

    if (track !== undefined) {
      return { name, sound: track.sound, role: track.role, layer: false, parent: null };
    }

    const layer = score.layers.find((candidate) => candidate.name === name);

    if (layer === undefined) {
      return null;
    }

    const parent = score.tracks.find((candidate) => candidate.name === layer.parent);

    return {
      name,
      sound: layer.sound ?? parent?.sound ?? "",
      role: parent?.role ?? "layer",
      layer: true,
      parent: layer.parent,
    };
  }
}
