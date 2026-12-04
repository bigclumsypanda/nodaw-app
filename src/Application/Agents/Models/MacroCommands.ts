import { MACRO_TARGETS } from "@/Domain/Transactions/Config/MacroTargets";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { MACRO_TARGET_ALIASES } from "../Config/MacroTargetAliases";

export class MacroCommands
{
  static of(track: string, entry: Record<string, unknown>): ScoreCommand[]
  {
    return Array.isArray(entry["macros"]) ? (entry["macros"] as Array<Record<string, unknown>>).map((macro) => MacroCommands.one(track, macro)) : [];
  }

  static one(track: string, macro: Record<string, unknown>): ScoreCommand
  {
    const written = String(macro["name"]).trim();
    const target = MacroCommands.target(String(macro["target"]));
    const unprefixed = written.startsWith(`${track}.`) ? written.slice(track.length + 1) : written;
    const cleaned = unprefixed.replace(/[\s-]+/gu, "_").replace(/[^\p{L}\p{N}_]/gu, "");
    const name = cleaned === "" ? target.slice(target.lastIndexOf(".") + 1).replace(/[^\p{L}\p{N}_]/gu, "_") : cleaned;

    return {
      kind: "setMacro",
      track,
      name: /^\p{N}/u.test(name) ? `_${name}` : name,
      target,
      range: typeof macro["range"] === "string" ? macro["range"] : null,
      curve: typeof macro["curve"] === "string" ? macro["curve"] : null,
      defaultValue: typeof macro["default"] === "string" ? macro["default"] : null,
    };
  }

  private static target(written: string): string
  {
    if (MACRO_TARGETS.has(written)) {
      return written;
    }

    const alias = MACRO_TARGET_ALIASES[written];

    if (alias !== undefined) {
      return alias;
    }

    const name = written.slice(written.indexOf(".") + 1);
    const near = [...MACRO_TARGETS].filter((known) => known.slice(known.indexOf(".") + 1) === name);

    return near.length === 1 && near[0] !== undefined ? near[0] : written;
  }
}
