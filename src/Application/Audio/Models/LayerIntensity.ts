import { layerHeadroomDb } from "@/Application/Audio/Config/AudioPlanConfig";
import type { AutoMixTrackContext } from "@/Application/Audio/Interfaces/AutoMixTrackContext";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class LayerIntensity
{
  static apply(input: { readonly score: Score; readonly intensity: number; readonly tracks: readonly TrackPlan[]; readonly contexts: Map<string, AutoMixTrackContext> }): void
  {
    const { score, intensity, contexts } = input;
    const activeLayers = new Map<string, number>();

    for (const layer of score.layers) {
      if (layer.level <= intensity && score.tracks.some((track) => track.name === layer.parent)) {
        activeLayers.set(layer.parent, (activeLayers.get(layer.parent) ?? 0) + 1);
      }
    }

    for (const track of input.tracks) {
      const layer = score.layers.find((candidate) => candidate.name === track.id);
      let headroom = 0;

      if (layer !== undefined) {
        if (layer.level > intensity) {
          track.mute = true;
        } else {
          headroom = layerHeadroomDb(activeLayers.get(layer.parent) ?? 0);
        }
      } else {
        headroom = layerHeadroomDb(activeLayers.get(track.id) ?? 0);
      }

      track.gainDb -= headroom;

      const context = contexts.get(track.id);

      if (context !== undefined) {
        contexts.set(track.id, { ...context, offsetDb: context.offsetDb - headroom });
      }
    }
  }
}
