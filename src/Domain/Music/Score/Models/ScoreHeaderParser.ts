import { SCORE_GEN_VERSION } from "../../Score/Config/ScoreVersions";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { FormEntry, ScoreDiagnostic, SectionDef, SongHeader } from "../../Score/Types/ScoreAst";

export class ScoreHeaderParser
{
  static parseSong(stripped: string, line: number, diagnostics: ScoreDiagnostic[]): SongHeader
  {
    let tempo = 120;
    let keyTonic = "C";
    let keyMode = "ionian";
    let meterNum = 4;
    let meterDen = 4;
    let swing = 0;
    let seed = 1;
    let gen = SCORE_GEN_VERSION;
    let feel: string | null = null;
    let feelAmount: number | null = null;
    const tokens = ScoreLineReader.tokenize(stripped).slice(1);

    for (const token of tokens) {
      const eq = token.indexOf("=");

      if (eq === -1) {
        diagnostics.push(ScoreLineReader.fail(line, stripped.indexOf(token) + 1, "syntax", `Unexpected token \`${token}\` in song header.`, "Use `key=value` pairs, e.g. `tempo=92 key=D:dorian`."));
        continue;
      }

      const key = token.slice(0, eq);
      const value = token.slice(eq + 1);

      if (key === "tempo") {
        tempo = Number(value) || 120;
        continue;
      }

      if (key === "key") {
        const parts = value.split(":");
        keyTonic = parts[0] ?? "C";
        keyMode = (parts[1] ?? "ionian").toLowerCase();
        continue;
      }

      if (key === "meter") {
        const parts = value.split("/");
        meterNum = Number(parts[0]) || 4;
        meterDen = Number(parts[1]) || 4;
        continue;
      }

      if (key === "swing") {
        swing = Number(value) || 0;
        continue;
      }

      if (key === "seed") {
        seed = Number(value) || 0;
        continue;
      }

      if (key === "gen") {
        gen = Number(value) || SCORE_GEN_VERSION;
        continue;
      }

      if (key === "feel") {
        feel = value;
        continue;
      }

      if (key === "feel.amount") {
        feelAmount = Math.max(0, Math.min(1, Number(value) || 0));
        continue;
      }

      diagnostics.push(
        ScoreLineReader.fail(line, stripped.indexOf(token) + 1, "syntax", `Unknown song header key \`${key}\`.`, "Supported keys: tempo, key, meter, swing, seed, gen, feel, feel.amount."),
      );
    }

    return { tempo, keyTonic, keyMode, meterNum, meterDen, swing, seed, gen, feel, feelAmount, line };
  }

  static parseForm(stripped: string, line: number, form: FormEntry[], diagnostics: ScoreDiagnostic[]): void
  {
    const tokens = ScoreLineReader.tokenize(stripped).slice(1);

    if (tokens.length === 0) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Empty `form` line.", "Write e.g. `form intro:4 A:8 B:8`."));

      return;
    }

    for (const token of tokens) {
      const colon = token.lastIndexOf(":");

      if (colon === -1) {
        diagnostics.push(ScoreLineReader.fail(line, stripped.indexOf(token) + 1, "syntax", `Form entry \`${token}\` misses bar count.`, "Write entries as `Section:bars`, e.g. `A:8` or `B/calm:8`."));
        continue;
      }

      const addrText = token.slice(0, colon);
      const bars = Number(token.slice(colon + 1));
      const addr = ScoreLineReader.parseSectionAddress(addrText);

      if (addr === null || !Number.isFinite(bars) || bars <= 0) {
        diagnostics.push(ScoreLineReader.fail(line, stripped.indexOf(token) + 1, "syntax", `Invalid form entry \`${token}\`.`, "Write entries as `Section:bars`, e.g. `A:8` or `B/calm:8`."));
        continue;
      }

      form.push({ section: addr.section, variant: addr.variant, bars: Math.floor(bars), occurrence: 0, line });
    }
  }

  static assignOccurrences(form: FormEntry[]): void
  {
    const counters = new Map<string, number>();

    for (let i = 0; i < form.length; i += 1) {
      const entry = form[i];

      if (entry === undefined) {
        continue;
      }

      const key = `${entry.section}/${entry.variant ?? ""}`;
      const next = (counters.get(key) ?? 0) + 1;
      counters.set(key, next);
      form[i] = { ...entry, occurrence: next };
    }
  }

  static parseSection(stripped: string, line: number, sections: SectionDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const tokens = ScoreLineReader.tokenize(stripped);

    if (tokens.length < 2) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Section line misses a name.", "Write e.g. `section B key=G:mixolydian tempo=100`."));

      return;
    }

    const name = tokens[1] ?? "";
    let keyTonic: string | null = null;
    let keyMode: string | null = null;
    let tempo: number | null = null;
    let meterNum: number | null = null;
    let meterDen: number | null = null;

    for (const token of tokens.slice(2)) {
      const eq = token.indexOf("=");

      if (eq === -1) {
        diagnostics.push(ScoreLineReader.fail(line, stripped.indexOf(token) + 1, "syntax", `Unexpected token \`${token}\` in section line.`, "Use `key=…`, `tempo=…` and `meter=…` overrides."));
        continue;
      }

      const key = token.slice(0, eq);
      const value = token.slice(eq + 1);

      if (key === "key") {
        const parts = value.split(":");
        keyTonic = parts[0] ?? null;
        keyMode = (parts[1] ?? "ionian").toLowerCase();
      } else if (key === "tempo") {
        tempo = Number(value) || null;
      } else if (key === "meter") {
        const parts = value.split("/");
        meterNum = Number(parts[0]) || null;
        meterDen = Number(parts[1]) || null;
      } else {
        diagnostics.push(ScoreLineReader.fail(line, stripped.indexOf(token) + 1, "syntax", `Unknown section key \`${key}\`.`, "Supported keys: key, tempo, meter."));
      }
    }

    sections.push({ name, keyTonic, keyMode, tempo, meterNum, meterDen, line });
  }
}
