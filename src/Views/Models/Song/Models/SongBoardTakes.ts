import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class SongBoardTakes
{
  static of(score: Score, track: string): { readonly label: string; readonly stem: string } | null
  {
    const take = score.tracks.find((candidate) => candidate.name === track)?.take ?? null;

    return take === null ? null : { label: score.takes.find((candidate) => candidate.name === take.take)?.label ?? take.take, stem: take.stem };
  }
}
