import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { ScoreCommand } from "../Types/ScoreCommand";

export class ScoreTakeCommandEditor
{
  static setTake(score: Score, command: Extract<ScoreCommand, { kind: "setTake" }>): { score: Score; changed: string[]; error?: string }
  {
    const take = { name: command.name, file: command.file, label: command.label, line: 0 };
    const exists = score.takes.some((candidate) => candidate.name === command.name);
    const takes = exists ? score.takes.map((candidate) => (candidate.name === command.name ? take : candidate)) : [...score.takes, take];

    return { score: { ...score, takes }, changed: [`take:${command.name}`] };
  }

  static removeTake(score: Score, name: string): { score: Score; changed: string[]; error?: string }
  {
    if (score.tracks.some((track) => track.take?.take === name)) {
      return { score, changed: [], error: `Take \`${name}\` is played by an audio track; remove that track first.` };
    }

    if (!score.takes.some((take) => take.name === name)) {
      return { score, changed: [], error: `Unknown take \`${name}\`.` };
    }

    return { score: { ...score, takes: score.takes.filter((take) => take.name !== name) }, changed: [`take:${name}`] };
  }
}
