import { PluginEffectTargets } from "@/Application/Plugins/Models/PluginEffectTargets";
import type { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

export class PluginParamRangeGuard
{
  static screen(score: Pick<Score, "effects" | "plugins">, commands: readonly ScoreCommand[], index: PluginIndex): { readonly commands: ScoreCommand[]; readonly rejected: string[] }
  {
    const kept: ScoreCommand[] = [];
    const rejected: string[] = [];

    for (const command of commands) {
      const problem = PluginParamRangeGuard.commandProblem(score, command, index);

      if (problem === null) {
        kept.push(command);
        continue;
      }

      rejected.push(problem);
    }

    return { commands: kept, rejected };
  }

  private static commandProblem(score: Pick<Score, "effects" | "plugins">, command: ScoreCommand, index: PluginIndex): string | null
  {
    if (command.kind === "setMacro") {
      const given = [...(command.range?.split("..") ?? []), command.defaultValue ?? ""].filter((value) => value.trim() !== "");
      const values = given.map(Number);

      return PluginParamRangeGuard.problem(score, { owner: command.track, target: command.target, values }, index);
    }

    if (command.kind === "setAutomation") {
      const values = command.lane.points.map((point) => point.value);

      return PluginParamRangeGuard.problem(score, { owner: command.lane.track, target: command.lane.target, values }, index);
    }

    return null;
  }

  private static problem(score: Pick<Score, "effects" | "plugins">, request: { readonly owner: string; readonly target: string; readonly values: readonly number[] }, index: PluginIndex): string | null
  {
    if (!request.target.includes(".param:")) {
      return null;
    }

    const param = PluginEffectTargets.param(score, request.owner, request.target, index);

    if (param === undefined) {
      return null;
    }

    const margin = (param.max - param.min) * 1e-6;
    const outside = request.values.filter((value) => Number.isFinite(value) && (value < param.min - margin || value > param.max + margin));

    if (outside.length === 0) {
      return null;
    }

    const [low, , high] = param.text;
    const shown = low !== undefined && high !== undefined ? ` (the plugin shows ${low}..${high})` : "";

    return `${request.owner} ${request.target}: ${param.name} takes plain values ${param.min}..${param.max}${shown}, not ${
      outside.join(", ")
    }; set it in the plugin's own words with set_effects params, or use values in that range.`;
  }
}
