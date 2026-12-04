import { PLUGIN_ID_PATTERN, SCORE_PLUGIN_ID_PATTERN, SCORE_PLUGIN_SLUG_PATTERN } from "../../Score/Config/ScorePatterns";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { PluginDef, ScoreDiagnostic } from "../../Score/Types/ScoreAst";

export class ScorePluginParser
{
  static parse(stripped: string, line: number, plugins: PluginDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const match = /^plugin\s+(\S+)\s*=\s*(?:"([^"]*)"|(\S+))$/u.exec(stripped);
    const hint = "Write e.g. `plugin surge = org.surge-synth-team.surge-xt`.";

    if (match === null) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Invalid plugin line.", hint));

      return;
    }

    const slug = match[1] ?? "";
    const quoted = match[2];
    const id = quoted ?? match[3] ?? "";

    if (!SCORE_PLUGIN_SLUG_PATTERN.test(slug)) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Invalid plugin alias \`${slug}\`.`, "An alias is lowercase letters, digits and dashes, starting with a letter."));

      return;
    }

    if (!(quoted === undefined ? SCORE_PLUGIN_ID_PATTERN : PLUGIN_ID_PATTERN).test(id)) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Invalid CLAP plugin id \`${id}\`.`, hint));

      return;
    }

    if (plugins.some((plugin) => plugin.slug === slug)) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Duplicate plugin alias \`${slug}\`.`, "Declare each plugin once."));

      return;
    }

    plugins.push({ slug, id, line });
  }
}
