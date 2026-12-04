import type { GearDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class ScoreGearCommandEditor
{
  static released(before: Score, after: Score): { score: Score; changed: string[] }
  {
    const named = (score: Score, entry: GearDef): boolean => score.tracks.some((track) => track[entry.kind] === entry.alias);
    const unused = after.gear.filter((entry) => named(before, entry) && !named(after, entry));

    if (unused.length === 0) {
      return { score: after, changed: [] };
    }

    return { score: { ...after, gear: after.gear.filter((entry) => !unused.includes(entry)) }, changed: unused.map((entry) => `${entry.kind}:${entry.alias}`) };
  }

  static setGear(score: Score, kind: GearDef["kind"], alias: string, asset: string): { score: Score; changed: string[]; error?: string }
  {
    const index = score.gear.findIndex((entry) => entry.kind === kind && entry.alias === alias);
    const gear = [...score.gear];

    if (index === -1) {
      gear.push({ kind, alias, asset, line: 0 });
    } else {
      gear[index] = { ...gear[index]!, asset };
    }

    return { score: { ...score, gear }, changed: [`${kind}:${alias}`] };
  }

  static removeGear(score: Score, kind: GearDef["kind"], alias: string): { score: Score; changed: string[]; error?: string }
  {
    if (score.tracks.some((track) => track[kind] === alias)) {
      return { score, changed: [], error: `${kind === "amp" ? "Amp" : "Cabinet"} \`${alias}\` is used by a track; change that track first.` };
    }

    if (!score.gear.some((entry) => entry.kind === kind && entry.alias === alias)) {
      return { score, changed: [], error: `Unknown ${kind} \`${alias}\`.` };
    }

    return { score: { ...score, gear: score.gear.filter((entry) => entry.kind !== kind || entry.alias !== alias) }, changed: [`${kind}:${alias}`] };
  }
}
