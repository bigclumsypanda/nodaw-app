import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class ListenHarmonyTracks
{
  static of(score: Score): ReadonlySet<string>
  {
    const excludedRoles = new Set(["drums", "fx"]);
    const excludedSound = /^(?:kit|drum|sfx)\//u;
    const harmony = new Set<string>();

    for (const track of score.tracks) {
      if (!excludedRoles.has(track.role) && !excludedSound.test(track.sound)) {
        harmony.add(track.name);
      }
    }

    for (const layer of score.layers) {
      const parent = score.tracks.find((track) => track.name === layer.parent);

      if (parent !== undefined && harmony.has(parent.name)) {
        harmony.add(layer.name);
      }
    }

    return harmony;
  }
}
