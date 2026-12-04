import { GearAssetNames } from "@/Application/Gear/Models/GearAssetNames";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class SongBoardGear
{
  static of(score: Score, track: string | null): string | null
  {
    const definition = score.tracks.find((entry) => entry.name === track);

    const names = (["amp", "cab"] as const).flatMap((kind) => {
      const asset = score.gear.find((entry) => entry.kind === kind && entry.alias === definition?.[kind])?.asset;

      return asset === undefined ? [] : [GearAssetNames.display(asset)];
    });

    return names.length === 0 ? null : names.join(" · ");
  }
}
