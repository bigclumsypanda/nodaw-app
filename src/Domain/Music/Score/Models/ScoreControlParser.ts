import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { MacroDef, MixEntry, ScoreDiagnostic } from "../../Score/Types/ScoreAst";

export class ScoreControlParser
{
  static parseMacro(stripped: string, line: number, macros: MacroDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const tokens = ScoreLineReader.tokenize(stripped);

    if (tokens.length < 3) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Invalid macro line.", "Write e.g. `macro pad.brightness = sound.cutoff range=0.2..0.9 curve=exp default=0.5`."));

      return;
    }

    let dotted = tokens[1] ?? "";
    let extra: string[];
    let target: string;

    if (tokens[2] === "=") {
      target = tokens[3] ?? "";
      extra = tokens.slice(4);
    } else {
      const eq = dotted.indexOf("=");

      if (eq === -1) {
        diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Macro line misses `= <target>`.", "Write e.g. `macro pad.brightness = sound.cutoff range=0.2..0.9 curve=exp default=0.5`."));

        return;
      }

      target = dotted.slice(eq + 1);
      dotted = dotted.slice(0, eq);
      extra = tokens.slice(2);
    }

    if (target === "") {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Macro line misses its target.", "Write e.g. `macro pad.brightness = sound.cutoff`."));

      return;
    }

    const dot = dotted.indexOf(".");

    if (dot === -1) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Macro \`${dotted}\` misses track prefix.`, "Write the macro as `<track>.<name>`, e.g. `pad.brightness`."));

      return;
    }

    const track = dotted.slice(0, dot);
    const name = dotted.slice(dot + 1);
    let range: string | null = null;
    let curve: string | null = null;
    let defaultValue: string | null = null;

    for (const token of extra) {
      const eq = token.indexOf("=");

      if (eq === -1) {
        continue;
      }

      const key = token.slice(0, eq);
      const value = token.slice(eq + 1);

      if (key === "range") {
        range = value;
      } else if (key === "curve") {
        curve = value;
      } else if (key === "default") {
        defaultValue = value;
      }
    }

    macros.push({ track, name, target, range, curve, defaultValue, line });
  }

  static parseMix(stripped: string, line: number, mix: MixEntry[], diagnostics: ScoreDiagnostic[]): void
  {
    const after = stripped.slice("mix".length).trim();

    if (after === "") {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Empty `mix` line.", "Write e.g. `mix bass level=-2 space=0.1 ; lead space=0.35`."));

      return;
    }

    for (const group of after.split(";")) {
      const tokens = ScoreLineReader.tokenize(group.trim());

      if (tokens.length === 0) {
        continue;
      }

      const track = tokens[0] ?? "";
      const params: Record<string, string | number> = {};

      for (const token of tokens.slice(1)) {
        const eq = token.indexOf("=");

        if (eq === -1) {
          diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Unexpected mix token \`${token}\`.`, "Use `key=value` pairs grouped per track and separated by `;`."));
          continue;
        }

        const value = ScoreLineReader.parseValue(token.slice(eq + 1));
        params[token.slice(0, eq)] = typeof value === "boolean" ? String(value) : value;
      }

      mix.push({ track, params });
    }
  }

  static parseMaster(stripped: string, line: number, diagnostics: ScoreDiagnostic[]): Record<string, string>
  {
    const tokens = ScoreLineReader.tokenize(stripped).slice(1);
    const params: Record<string, string> = {};

    for (const token of tokens) {
      const eq = token.indexOf("=");

      if (eq === -1) {
        diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Unexpected master token \`${token}\`.`, "Use `key=value` pairs, e.g. `master target=streaming`."));
        continue;
      }

      params[token.slice(0, eq)] = token.slice(eq + 1);
    }

    return params;
  }
}
