import { NO_GEAR, SCORE_GEAR_ASSET_PATTERN, SCORE_PLUGIN_SLUG_PATTERN } from "../../Score/Config/ScorePatterns";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { GearDef, LayerDef, ScoreDiagnostic, TrackDef } from "../../Score/Types/ScoreAst";

export class ScoreGearParser
{
  static parse(stripped: string, line: number, gear: GearDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const match = /^(amp|cab)\s+(\S+)\s*=\s*(\S+)$/u.exec(stripped);
    const kind = match?.[1] === "cab" ? "cab" : "amp";
    const hint = kind === "amp" ? "Write e.g. `amp plexi = amp-1a2b3c4d-plexi-crunch.nam`." : "Write e.g. `cab v30 = cab-1a2b3c4d-v30-sm57.wav`.";

    if (match === null) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Invalid ${kind} line.`, hint));

      return;
    }

    const alias = match[2] ?? "";
    const asset = match[3] ?? "";

    if (!SCORE_PLUGIN_SLUG_PATTERN.test(alias) || alias === NO_GEAR) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Invalid ${kind} alias \`${alias}\`.`, "An alias is lowercase letters, digits and dashes, starting with a letter (not `none`)."));

      return;
    }

    if (SCORE_GEAR_ASSET_PATTERN.exec(asset)?.[1] !== kind) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `\`${asset}\` is not a project ${kind === "amp" ? "amp capture" : "cabinet IR"}.`, hint));

      return;
    }

    if (gear.some((entry) => entry.kind === kind && entry.alias === alias)) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Duplicate ${kind} alias \`${alias}\`.`, `Declare each ${kind} once.`));

      return;
    }

    gear.push({ kind, alias, asset, line });
  }

  static check(gear: readonly GearDef[], tracks: readonly TrackDef[], diagnostics: ScoreDiagnostic[]): void
  {
    for (const track of tracks) {
      for (const kind of ["amp", "cab"] as const) {
        const alias = track[kind];

        if (alias !== null && alias !== NO_GEAR && !gear.some((entry) => entry.kind === kind && entry.alias === alias)) {
          diagnostics.push(
            ScoreLineReader.fail(track.line, 1, "unknown-gear", `Track \`${track.name}\` plays ${kind} \`${alias}\`, which is not declared.`, `Add \`${kind} ${alias} = …\` or pick another ${kind}.`),
          );
        }
      }
    }
  }

  static ofLayer(layer: LayerDef, tracks: readonly TrackDef[], kind: "amp" | "cab"): string | null
  {
    return tracks.find((track) => track.name === layer.parent)?.[kind] ?? null;
  }
}
