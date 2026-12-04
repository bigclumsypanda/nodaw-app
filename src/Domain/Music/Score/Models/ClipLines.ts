import type { ClipLine } from "../Types/ScoreAst";

export class ClipLines
{
  static last(clips: readonly ClipLine[], matches: (clip: ClipLine) => boolean): ClipLine | undefined
  {
    for (let index = clips.length - 1; index >= 0; index -= 1) {
      const clip = clips[index];

      if (clip !== undefined && matches(clip)) {
        return clip;
      }
    }

    return undefined;
  }
}
