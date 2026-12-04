import { GearSearch } from "@/Application/Gear/Models/GearSearch";
import { NO_GEAR } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { GearDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { MusicToolContext } from "./MusicToolContext";

export class GearToolCommands
{
  static async of(context: MusicToolContext, score: Score, entries: readonly Record<string, unknown>[]): Promise<{ readonly commands: ScoreCommand[]; readonly rejected: string[] }>
  {
    const commands: ScoreCommand[] = [];
    const rejected: string[] = [];
    const declared: GearDef[] = [...score.gear];

    for (const entry of entries) {
      const track = String(entry["track"]);

      for (const kind of ["amp", "cab"] as const) {
        const value = entry[kind];

        if (typeof value !== "string") {
          continue;
        }

        const result = await GearToolCommands.one(context, declared, track, kind, value);

        if ("error" in result) {
          rejected.push(`track ${track}: ${result.error}`);
          continue;
        }

        for (const command of result.commands) {
          if (command.kind === "setGear") {
            declared.push({ kind: command.gear, alias: command.alias, asset: command.asset, line: 0 });
          }
        }

        commands.push(...result.commands);
      }
    }

    return { commands, rejected };
  }

  private static async one(
    context: MusicToolContext,
    declared: readonly GearDef[],
    track: string,
    kind: "amp" | "cab",
    value: string,
  ): Promise<{ readonly commands: ScoreCommand[] } | { readonly error: string }>
  {
    if (value === "default" || value === NO_GEAR || declared.some((entry) => entry.kind === kind && entry.alias === value)) {
      return { commands: [{ kind: "setTrack", track, [kind]: value === "default" ? null : value }] };
    }

    const gear = context.gear;
    const item = gear?.library.item(value);

    if (gear === undefined || item === undefined || item.kind !== kind) {
      const close = gear === undefined ? [] : GearSearch.search(gear.library.snapshot().items, { text: value.replace(/^(amp|cab)\//u, "").replace(/-/gu, " "), kind, limit: 5 });

      return {
        error: `unknown ${kind} \`${value}\`; use an id from find_sounds source=${kind}, a declared alias, \`none\` or \`default\`${
          close.length === 0 ? "" : ` (close matches: ${close.map((match) => match.id).join(", ")})`
        }`,
      };
    }

    try {
      return { commands: await gear.assigner.prepare(item, track, declared) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
}
