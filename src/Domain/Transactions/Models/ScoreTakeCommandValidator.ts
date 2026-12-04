import { SCORE_TAKE_FILE_PATTERN, SCORE_TAKE_NAME_PATTERN, TAKE_STEMS } from "@/Domain/Music/Score/Config/ScorePatterns";
import { ScoreLineReader } from "@/Domain/Music/Score/Models/ScoreLineReader";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { ScoreCommand } from "../Types/ScoreCommand";

export class ScoreTakeCommandValidator
{
  static setTake(command: Extract<ScoreCommand, { kind: "setTake" }>): string | null
  {
    if (!SCORE_TAKE_FILE_PATTERN.test(command.file)) {
      return `\`${command.file}\` is not a project file id (e.g. \`f3\`).`;
    }

    const label = command.label;

    if (label !== null && (label.length > 128 || label.includes("#") || ScoreLineReader.hasForbiddenTextChars(label))) {
      return "A take's file name is at most 128 printable characters without quotes or `#`.";
    }

    return ScoreTakeCommandValidator.name(command.name);
  }

  static name(name: string): string | null
  {
    return SCORE_TAKE_NAME_PATTERN.test(name) ? null : `Take name \`${name}\` must be a letter, then letters, digits, \`-\` or \`_\` (at most 32).`;
  }

  static trackTake(score: Score, command: Extract<ScoreCommand, { kind: "setTrack" }>): string | null
  {
    const take = command.take;

    if (take === undefined) {
      return null;
    }

    if (command.sound !== undefined || command.chain !== undefined) {
      return "An audio track plays a take: give it `take` and `stem`, no sound or chain.";
    }

    if (!score.takes.some((candidate) => candidate.name === take.take)) {
      return `Take \`${take.take}\` is not declared; declare it first (\`take ${take.take} = f<n>\`).`;
    }

    return TAKE_STEMS.includes(take.stem) ? null : `\`${take.stem}\` is not a stem; use ${TAKE_STEMS.join(", ")}.`;
  }
}
