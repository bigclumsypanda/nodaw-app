import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { MACRO_TARGETS } from "../Config/MacroTargets";
import type { ScoreCommand } from "../Types/ScoreCommand";
import { ScorePluginCommandValidator } from "./ScorePluginCommandValidator";
import { ScoreValueValidator } from "./ScoreValueValidator";

export class ScoreMacroCommandValidator
{
  static setMacro(score: Score, command: Extract<ScoreCommand, { kind: "setMacro" }>): string | null
  {
    const reference = ScoreMacroCommandValidator.macroReference(score, command.track, command.name);

    if (reference !== null) {
      return reference;
    }

    const targetProblem = ScoreMacroCommandValidator.macroTarget(score, command.track, command.target, command.range);

    if (targetProblem !== null) {
      return targetProblem;
    }

    const defaultProblem = ScoreMacroCommandValidator.macroDefault(command.range, command.defaultValue);

    if (defaultProblem !== null) {
      return defaultProblem;
    }

    if (command.range !== undefined && command.range !== null && !ScoreValueValidator.validRange(command.range)) {
      return `Macro range \`${command.range}\` must look like \`0.2..0.9\` with the low bound first.`;
    }

    if (command.curve !== undefined && command.curve !== null && !ScoreValueValidator.validCurve(command.curve)) {
      return `Macro curve \`${command.curve}\` must be \`lin\`, \`exp\` or \`log\`.`;
    }

    return command.defaultValue === undefined || command.defaultValue === null ? null : ScoreValueValidator.safeText(command.defaultValue, "Macro default");
  }

  static macroReference(score: Score, track: string, name: string): string | null
  {
    const isTrack = score.tracks.some((candidate) => candidate.name === track) || score.layers.some((layer) => layer.name === track);

    if (!isTrack) {
      return `Macro track \`${track}\` is not a track or layer.`;
    }

    return ScoreValueValidator.identifier(name, "Macro name", ScoreValueValidator.MACRO_NAME);
  }

  private static macroTarget(score: Score, track: string, target: string, range?: string | null): string | null
  {
    if (FxParamTarget.is(target)) {
      return ScoreMacroCommandValidator.effectTarget(score, track, target, range);
    }

    if (ScorePluginCommandValidator.isChainParamTarget(target)) {
      const chain = score.tracks.find((entry) => entry.name === track)?.chain ?? "";

      return chain.startsWith("plugin/") ? null : `Macro target \`${target}\` moves a plugin effect parameter; track \`${track}\` has no plugin effect chain.`;
    }

    if (ScorePluginCommandValidator.isParamTarget(target)) {
      const sound = score.tracks.find((entry) => entry.name === track)?.sound ?? "";

      return sound.startsWith("plugin/") ? null : `Macro target \`${target}\` moves a plugin parameter; track \`${track}\` does not play a plugin sound.`;
    }

    if (!ScoreValueValidator.MACRO_TARGET.test(target)) {
      return `Macro target \`${target}\` must be \`gen.<param>\`, \`sound.<param>\`, \`sound.param:<id>\`, \`drum.<param>\`, \`mix.<param>\` or \`send.<param>\`.`;
    }

    if (!MACRO_TARGETS.has(target)) {
      const name = target.slice(target.indexOf(".") + 1).toLowerCase();
      const near = [...MACRO_TARGETS].filter((known) => known.slice(known.indexOf(".") + 1).toLowerCase() === name);
      let suggestion = near.length === 0 ? "" : ` Did you mean ${near.map((known) => `\`${known}\``).join(" or ")}?`;

      if (near.length === 0 && target.startsWith("mix.")) {
        suggestion = " Mix values such as punch, drive, width, room, echo and texture are set once with set_mix, not bound to a control.";
      }

      return `Macro target \`${target}\` is not a known parameter.${suggestion} Known: ${[...MACRO_TARGETS].join(", ")}.`;
    }

    return null;
  }

  private static effectTarget(score: Score, track: string, target: string, range: string | null | undefined): string | null
  {
    const address = FxParamTarget.resolve(target, score.effects.find((chain) => chain.target === track));

    if (typeof address === "string") {
      return `Macro target \`${target}\`: ${address}`;
    }

    const [low, high] = (range ?? "").split("..").map(Number);
    const outside = [low, high].some((bound) => bound !== undefined && Number.isFinite(bound) && (bound < address.range[0] || bound > address.range[1]));

    return outside ? `Macro range \`${range ?? ""}\` must lie within ${address.range[0]}..${address.range[1]} for \`${target}\`.` : null;
  }

  private static macroDefault(range: string | null | undefined, defaultValue: string | null | undefined): string | null
  {
    if (range === undefined || range === null || defaultValue === undefined || defaultValue === null) {
      return null;
    }

    const parts = range.split("..").map((part) => Number.parseFloat(part));
    const value = Number.parseFloat(defaultValue);

    if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1]) || !Number.isFinite(value)) {
      return null;
    }

    const min = Math.min(parts[0]!, parts[1]!);
    const max = Math.max(parts[0]!, parts[1]!);

    return value >= min && value <= max ? null : `Macro default \`${defaultValue}\` must be within its range ${range}.`;
  }
}
