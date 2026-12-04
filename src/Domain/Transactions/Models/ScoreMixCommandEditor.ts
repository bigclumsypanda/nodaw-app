import type { MixEntry, ReferenceDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { DEFAULT_SEND_ROLES, DEFAULT_SEND_SPACE, MIX_PARAM_DEFAULTS, MIX_RANGES } from "../Config/MixRanges";
import type { ScoreEditResult } from "../Interfaces/ScoreEditResult";
import type { ScoreCommand } from "../Types/ScoreCommand";

export class ScoreMixCommandEditor
{
  static setMix(score: Score, command: Extract<ScoreCommand, { kind: "setMix" }>): ScoreEditResult
  {
    const existing = score.mix.find((entry) => entry.track === command.track);
    const updated: MixEntry = { track: command.track, params: { ...existing?.params, ...command.params } };

    if (existing !== undefined && JSON.stringify(existing.params) === JSON.stringify(updated.params)) {
      return { score, changed: [] };
    }

    const mix = existing === undefined ? [...score.mix, updated] : score.mix.map((entry) => (entry === existing ? updated : entry));

    return { score: { ...score, mix }, changed: [`mix@${command.track}`] };
  }

  static adjustMix(score: Score, command: Extract<ScoreCommand, { kind: "adjustMix" }>): ScoreEditResult
  {
    const existing = score.mix.find((entry) => entry.track === command.track);
    const params: Record<string, string | number> = { ...existing?.params };
    let changed = false;

    for (const [key, delta] of Object.entries(command.deltas)) {
      const range = MIX_RANGES[key] ?? [0, 1];
      const written = params[key];
      const isSet = typeof written === "number" && Number.isFinite(written);
      const current = isSet ? written : ScoreMixCommandEditor.unsetValue(score, command.track, key);
      const clamped = Math.max(range[0], Math.min(range[1], current + delta));
      const next = Math.round(clamped * 1_000) / 1_000;

      if (!isSet && next === current) {
        continue;
      }

      if (next !== current || !(key in params)) {
        changed = true;
      }

      params[key] = next;
    }

    if (!changed) {
      return { score, changed: [] };
    }

    const updated: MixEntry = { track: command.track, params };
    const mix = existing === undefined ? [...score.mix, updated] : score.mix.map((entry) => (entry === existing ? updated : entry));

    return { score: { ...score, mix }, changed: [`mix@${command.track}`] };
  }

  private static unsetValue(score: Score, track: string, key: string): number
  {
    if (key === "space" && DEFAULT_SEND_ROLES.has(ScoreMixCommandEditor.roleOf(score, track) ?? "")) {
      return DEFAULT_SEND_SPACE;
    }

    return MIX_PARAM_DEFAULTS[key] ?? 0;
  }

  private static roleOf(score: Score, track: string): string | null
  {
    const parent = score.layers.find((layer) => layer.name === track)?.parent ?? track;

    return score.tracks.find((candidate) => candidate.name === parent)?.role ?? null;
  }

  static removeMix(score: Score, track: string): ScoreEditResult
  {
    if (!score.mix.some((entry) => entry.track === track)) {
      return { score, changed: [], error: `No \`mix\` entry for \`${track}\`.` };
    }

    return { score: { ...score, mix: score.mix.filter((entry) => entry.track !== track) }, changed: [`mix@${track}`] };
  }

  static setMaster(score: Score, params: Readonly<Record<string, string>>): ScoreEditResult
  {
    const merged = Object.entries({ ...score.master, ...params }).filter(([, value]) => value !== "");

    return { score: { ...score, master: Object.fromEntries(merged) }, changed: ["master"] };
  }

  static setReference(score: Score, reference: Omit<ReferenceDef, "line">): ScoreEditResult
  {
    const references = [...score.references.filter((candidate) => candidate.name !== reference.name), { ...reference, line: 0 }];

    return { score: { ...score, references, master: { ...score.master, reference: reference.name } }, changed: [`reference@${reference.name}`, "master"] };
  }
}
