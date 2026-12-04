import { NO_GEAR, SCORE_GEAR_ASSET_PATTERN, SCORE_PLUGIN_SLUG_PATTERN } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { GearDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { ScoreCommand } from "../Types/ScoreCommand";

export class ScoreGearCommandValidator
{
  static setGear(command: Extract<ScoreCommand, { kind: "setGear" }>): string | null
  {
    const alias = ScoreGearCommandValidator.alias(command.gear, command.alias);

    if (alias !== null || SCORE_GEAR_ASSET_PATTERN.exec(command.asset)?.[1] === command.gear) {
      return alias;
    }

    const expected = command.gear === "amp" ? "amp capture (amp-<hash>-<name>.nam)" : "cabinet IR (cab-<hash>-<name>.wav)";

    return `\`${command.asset}\` is not a project ${expected}.`;
  }

  static alias(kind: GearDef["kind"], alias: string): string | null
  {
    if (SCORE_PLUGIN_SLUG_PATTERN.test(alias) && alias !== NO_GEAR) {
      return null;
    }

    return `${kind === "amp" ? "Amp" : "Cabinet"} alias \`${alias}\` must be lowercase letters, digits and dashes, starting with a letter (at most 32, not \`none\`).`;
  }

  static trackGear(score: Score, command: Extract<ScoreCommand, { kind: "setTrack" }>): string | null
  {
    for (const kind of ["amp", "cab"] as const) {
      const alias = command[kind];

      if (alias !== undefined && alias !== null && alias !== NO_GEAR && !score.gear.some((entry) => entry.kind === kind && entry.alias === alias)) {
        return `Track \`${command.track}\` names ${kind} \`${alias}\`, which is not declared; pick one with find_sounds source=${kind} and set it with set_sound (it adds the file to the project).`;
      }
    }

    return null;
  }
}
