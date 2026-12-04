import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class ScorePatchCommandEditor
{
  static setPatch(score: Score, name: string, text: string): { score: Score; changed: string[]; error?: string }
  {
    const index = score.patches.findIndex((patch) => patch.name === name);
    const patches = [...score.patches];

    if (index === -1) {
      patches.push({ name, text, line: 0 });
    } else {
      patches[index] = { ...patches[index]!, text };
    }

    return { score: { ...score, patches }, changed: [`patch:${name}`] };
  }

  static removePatch(score: Score, name: string): { score: Score; changed: string[]; error?: string }
  {
    const used = [...score.tracks, ...score.layers].some((entry) => entry.sound === `patch/${name}`);

    if (used) {
      return { score, changed: [], error: `Patch \`${name}\` is used by a track; change that sound first.` };
    }

    if (!score.patches.some((patch) => patch.name === name)) {
      return { score, changed: [], error: `Unknown patch \`${name}\`.` };
    }

    return { score: { ...score, patches: score.patches.filter((patch) => patch.name !== name) }, changed: [`patch:${name}`] };
  }
}
