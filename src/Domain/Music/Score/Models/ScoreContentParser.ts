import { SCORE_PATCH_NAME_PATTERN } from "../../Score/Config/ScorePatterns";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { ChordsLine, LayerDef, PatchDef, ScoreDiagnostic, TrackDef, TrackTake } from "../../Score/Types/ScoreAst";

export class ScoreContentParser
{
  static parsePatch(stripped: string, line: number, patches: PatchDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const after = stripped.slice("patch".length);
    const eq = after.indexOf("=");

    if (eq === -1) {
      diagnostics.push(
        ScoreLineReader.fail(line, 1, "syntax", "Patch line misses `=`.", "Write e.g. `patch lead1 = osc saw level=0.7 | filter lp cutoff=1200 | env amp a=0.01 d=0.3 s=0.5 r=0.3 -> amp`."),
      );

      return;
    }

    const name = after.slice(0, eq).trim();
    const text = after.slice(eq + 1).trim();

    if (!SCORE_PATCH_NAME_PATTERN.test(name)) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Invalid patch id \`${name}\`.`, "Use a lowercase identifier: a-z, 0-9, `-`, `_`."));

      return;
    }

    if (text === "" || text.length > 2_048 || ScoreLineReader.hasForbiddenTextChars(text)) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Invalid patch text.", "The recipe must be 1..2048 printable characters without quotes or control characters."));

      return;
    }

    if (patches.some((patch) => patch.name === name)) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Duplicate patch id \`${name}\`.`, "Patch ids must be unique."));

      return;
    }

    patches.push({ name, text, line });
  }

  static parseChords(stripped: string, line: number, chords: ChordsLine[], diagnostics: ScoreDiagnostic[]): void
  {
    const after = stripped.slice("chords".length).trim();
    const colon = after.indexOf(":");

    if (colon === -1) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Chords line misses `Section:` address.", "Write e.g. `chords A: i7 | IV9 | i7 | bVII`."));

      return;
    }

    const addr = ScoreLineReader.parseSectionAddress(after.slice(0, colon).trim());

    if (addr === null) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Invalid chords section address.", "Write e.g. `chords A: i7 | IV9` or `chords B/calm: …`."));

      return;
    }

    const symbols = after
      .slice(colon + 1)
      .split("|")
      .flatMap((part) => part.trim().split(/\s+/))
      .map((s) => s.trim())
      .filter((s) => s !== "");

    if (symbols.length === 0) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Chords line has no symbols.", "Write e.g. `chords A: i7 | IV9 | i7 | bVII`."));

      return;
    }

    chords.push({ section: addr.section, variant: addr.variant, symbols, line });
  }

  static parseTrack(stripped: string, line: number, tracks: TrackDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const tokens = ScoreLineReader.tokenize(stripped);

    if (tokens.length < 2) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Track line misses a name.", "Write e.g. `track bass sound=sfz/vcsl/upright role=bass`."));

      return;
    }

    const name = tokens[1] ?? "";
    let sound = "";
    let role = "";
    let degrees: "mode" | "major" = "mode";
    let articulation: string | null = null;
    let chain: string | null = null;
    const gear: { amp: string | null; cab: string | null } = { amp: null, cab: null };
    let take: string | null = null;
    let stem: string | null = null;

    for (const token of tokens.slice(2)) {
      const eq = token.indexOf("=");

      if (eq === -1) {
        diagnostics.push(
          ScoreLineReader.fail(
            line,
            stripped.indexOf(token) + 1,
            "syntax",
            `Unexpected token \`${token}\` in track line.`,
            "Use `sound=… role=…` and optionally `degrees=major`, `articulation=…` or `chain=…`; an audio track uses `take=… stem=… role=…`.",
          ),
        );

        continue;
      }

      const key = token.slice(0, eq);
      const value = token.slice(eq + 1);

      if (key === "sound") {
        sound = value;
      } else if (key === "role") {
        role = value;
      } else if (key === "degrees" && (value === "major" || value === "mode")) {
        degrees = value;
      } else if (key === "articulation" && value !== "") {
        articulation = value;
      } else if (key === "chain" && value !== "") {
        chain = value;
      } else if ((key === "amp" || key === "cab") && value !== "") {
        gear[key] = value;
      } else if (key === "take" && value !== "") {
        take = value;
      } else if (key === "stem" && value !== "") {
        stem = value;
      } else {
        diagnostics.push(
          ScoreLineReader.fail(
            line,
            stripped.indexOf(token) + 1,
            "syntax",
            `Unknown track key \`${key}\`.`,
            "Supported keys: sound, role, degrees=major|mode, articulation, chain, amp, cab; take and stem on an audio track.",
          ),
        );
      }
    }

    const audio: TrackTake | null = take === null ? null : { take, stem: stem ?? "" };

    if (audio !== null && (sound !== "" || stem === null || role === "")) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Audio track \`${name}\` needs take, stem and role and no sound.`, "Write e.g. `track vox take=B stem=vocals role=lead`."));

      return;
    }

    if (audio === null && role === "") {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Track \`${name}\` misses sound or role.`, "Write e.g. `track bass sound=sfz/vcsl/upright role=bass`."));

      return;
    }

    tracks.push({ name, sound, take: audio, role, degrees, articulation, chain, amp: gear.amp, cab: gear.cab, line });
  }

  static parseLayer(stripped: string, line: number, layers: LayerDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const tokens = ScoreLineReader.tokenize(stripped);

    if (tokens.length < 5) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Invalid layer line.", "Write e.g. `layer drums/intense of drums level=2 sound=sfz/naked-drums/kit`."));

      return;
    }

    const name = tokens[1] ?? "";

    if (tokens[2] !== "of") {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Layer line misses `of <parent>`.", "Write e.g. `layer drums/intense of drums level=2`."));

      return;
    }

    const parent = tokens[3] ?? "";
    let level = 1;
    let sound: string | null = null;
    let articulation: string | null = null;

    for (const token of tokens.slice(4)) {
      const eq = token.indexOf("=");

      if (eq === -1) {
        diagnostics.push(
          ScoreLineReader.fail(line, stripped.indexOf(token) + 1, "syntax", `Unexpected token \`${token}\` in layer line.`, "Use `level=N` and optionally `sound=…` and `articulation=…`."),
        );

        continue;
      }

      const key = token.slice(0, eq);
      const value = token.slice(eq + 1);

      if (key === "level") {
        level = Number(value) || 1;
      } else if (key === "sound") {
        sound = value;
      } else if (key === "articulation" && value !== "") {
        articulation = value;
      } else {
        diagnostics.push(ScoreLineReader.fail(line, stripped.indexOf(token) + 1, "syntax", `Unknown layer key \`${key}\`.`, "Supported keys: level, sound, articulation."));
      }
    }

    layers.push({ name, parent, level, sound, articulation, line });
  }
}
