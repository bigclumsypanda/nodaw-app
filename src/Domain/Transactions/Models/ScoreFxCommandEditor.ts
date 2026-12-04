import { FX_LIMITS } from "@/Domain/Music/Score/Config/FxKinds";
import { FxChainTarget } from "@/Domain/Music/Score/Models/FxChainTarget";
import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import { ScoreFxParser } from "@/Domain/Music/Score/Models/ScoreFxParser";
import type { FxChainDef, Score, ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreEditResult } from "../Interfaces/ScoreEditResult";
import type { ScoreCommand } from "../Types/ScoreCommand";

export class ScoreFxCommandEditor
{
  static validate(score: Score, command: Extract<ScoreCommand, { kind: "setEffects" }>): string | null
  {
    const ids = new Set([...score.tracks.map((track) => track.name), ...score.layers.map((layer) => layer.name)]);
    const target = FxChainTarget.of(command.target);

    if (target === null || (target.kind === "track" && !ids.has(command.target))) {
      return `Effect chain target \`${command.target}\` is not a track, layer, \`bus:<name>\` or \`master\`.`;
    }

    if (command.slots.length === 0) {
      return "An effect chain needs at least one effect; remove the chain instead.";
    }

    const adds = !score.effects.some((chain) => chain.target === command.target);

    if (adds && score.effects.length >= FX_LIMITS.maxChains) {
      return `A song holds at most ${FX_LIMITS.maxChains} effect chains.`;
    }

    const chains: FxChainDef[] = [];
    const diagnostics: ScoreDiagnostic[] = [];

    ScoreFxParser.parse(ScoreFxParser.print(command), 0, chains, diagnostics);
    ScoreFxParser.check(chains, score.tracks, score.layers, diagnostics);

    return diagnostics[0]?.message ?? null;
  }

  static setEffects(score: Score, command: Extract<ScoreCommand, { kind: "setEffects" }>): ScoreEditResult
  {
    const chain: FxChainDef = { target: command.target, slots: ScoreFxCommandEditor.canonical(command), line: 0 };
    const existing = score.effects.find((candidate) => candidate.target === chain.target);

    if (existing !== undefined && ScoreFxParser.print(existing) === ScoreFxParser.print(chain)) {
      return { score, changed: [] };
    }

    const effects = existing === undefined ? [...score.effects, chain] : score.effects.map((candidate) => (candidate === existing ? chain : candidate));

    return { score: { ...score, effects, ...ScoreFxCommandEditor.following(score, chain.target, chain) }, changed: [`fx@${chain.target}`] };
  }

  private static canonical(command: Extract<ScoreCommand, { kind: "setEffects" }>): FxChainDef["slots"]
  {
    const chains: FxChainDef[] = [];

    ScoreFxParser.parse(ScoreFxParser.print(command), 0, chains, []);

    return chains[0]?.slots ?? command.slots;
  }

  static removeEffects(score: Score, command: Extract<ScoreCommand, { kind: "removeEffects" }>): ScoreEditResult
  {
    if (!score.effects.some((chain) => chain.target === command.target)) {
      return { score, changed: [] };
    }

    const effects = score.effects.filter((chain) => chain.target !== command.target);

    return { score: { ...score, effects, ...ScoreFxCommandEditor.following(score, command.target, undefined) }, changed: [`fx@${command.target}`] };
  }

  private static following(score: Score, target: string, chain: FxChainDef | undefined): Pick<Score, "automation">
  {
    const resolves = (track: string, value: string): boolean => track !== target || !FxParamTarget.is(value) || typeof FxParamTarget.resolve(value, chain) !== "string";

    return { automation: score.automation.filter((lane) => resolves(lane.track, lane.target)) };
  }

  static withoutTracks(effects: readonly FxChainDef[], names: ReadonlySet<string>): FxChainDef[]
  {
    return effects
      .filter((chain) => !names.has(chain.target))
      .map((chain) => ({
        ...chain,
        slots: chain.slots.map((slot) => {
          const source = slot.words["sc"];

          if (source === undefined || !names.has(source)) {
            return slot;
          }

          const { sc: _sc, ...words } = slot.words;

          return { ...slot, words };
        }),
      }));
  }
}
