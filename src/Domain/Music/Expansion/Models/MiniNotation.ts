import type { MiniBar, MiniParseContext, MiniPattern, MiniStep } from "../../Expansion/Types/MiniPattern";
import { SCORE_LIMITS } from "../../Score/Config/ScoreLimits";
import { ARTICULATION_SUFFIXES } from "../Config/ArticulationShapes";

// Bounded nesting depth, `*n` multipliers and total steps keep untrusted input from blowing up parsing.
export class MiniNotation
{
  private static readonly MODIFIERS: readonly string[] = ["!", "?", "~", "=", ...Object.keys(ARTICULATION_SUFFIXES)];

  private static readonly GRACE_SUFFIXES: Readonly<Record<string, string>> = { none: "", flam: "=", drag: "==" };

  static parse(pattern: string, context: MiniParseContext): MiniPattern
  {
    const errors: Array<{ message: string; hint: string }> = [];
    let barTexts = MiniNotation.splitTopLevel(pattern, "|");

    if (barTexts.length > SCORE_LIMITS.maxPatternBars) {
      errors.push({
        message: `Pattern has ${barTexts.length} bars (limit ${SCORE_LIMITS.maxPatternBars}).`,
        hint: "Patterns loop over their section; score long through-composed material with `notes` or `abc` instead.",
      });

      barTexts = barTexts.slice(0, SCORE_LIMITS.maxPatternBars);
    }

    const bars: MiniBar[] = [];

    for (const barText of barTexts) {
      bars.push(MiniNotation.parseBar(barText, context.barIndex, errors));
    }

    const steps = bars.reduce((sum, bar) => sum + bar.steps.length, 0);

    if (steps > SCORE_LIMITS.maxPatternSteps) {
      errors.push({
        message: `Pattern expands to ${steps} steps (limit ${SCORE_LIMITS.maxPatternSteps}).`,
        hint: "Shorten the pattern or split it across bars with `|`.",
      });
    }

    return { bars, errors };
  }

  private static parseBar(barText: string, barIndex: number, errors: Array<{ message: string; hint: string }>): MiniBar
  {
    const tokens = MiniNotation.splitTopLevel(barText.trim(), " \t").filter((t) => t !== "");
    const steps: MiniStep[] = [];
    const count = Math.max(tokens.length, 1);

    if (tokens.length === 0) {
      return { steps };
    }

    for (let i = 0; i < tokens.length; i += 1) {
      MiniNotation.expandToken(tokens[i] ?? "", i / count, 1 / count, barIndex, 0, steps, errors);
    }

    steps.sort((a, b) => a.offset - b.offset);

    return { steps };
  }

  private static suffixOf(marks: Pick<MiniStep, "accent" | "chance" | "slur" | "articulation" | "ornament">): string
  {
    const grace = MiniNotation.GRACE_SUFFIXES[marks.ornament ?? "none"];
    let suffix = `${marks.chance ? "?" : ""}${marks.accent ? "!" : ""}${marks.slur ? "~" : ""}${grace}`;

    for (const [mark, name] of Object.entries(ARTICULATION_SUFFIXES)) {
      if (name === marks.articulation) {
        suffix += mark;
      }
    }

    return suffix;
  }

  private static ornamentOf(graces: number): MiniStep["ornament"]
  {
    if (graces >= 2) {
      return "drag";
    }

    return graces === 1 ? "flam" : null;
  }

  private static expandToken(token: string, offset: number, length: number, barIndex: number, depth: number, out: MiniStep[], errors: Array<{ message: string; hint: string }>): void
  {
    if (depth > SCORE_LIMITS.maxSubdivDepth) {
      errors.push({ message: `Subdivision in \`${token}\` is nested too deep.`, hint: `Keep \`[…]\` nesting at most ${SCORE_LIMITS.maxSubdivDepth} deep.` });

      return;
    }

    if (token === "." || token === "-") {
      out.push({ token, offset, length, accent: false, chance: false, hold: token === "-", articulation: null, slur: false, ornament: null });

      return;
    }

    let accent = false;
    let chance = false;
    let slur = false;
    let articulation: "staccato" | "tenuto" | null = null;
    let graces = 0;
    let core = token;

    while (MiniNotation.MODIFIERS.includes(core.slice(-1))) {
      const mark = core.slice(-1);

      core = core.slice(0, -1);

      if (mark === "!") {
        accent = true;
      } else if (mark === "?") {
        chance = true;
      } else if (mark === "~") {
        slur = true;
      } else if (mark === "=") {
        graces += 1;
      } else {
        articulation = ARTICULATION_SUFFIXES[mark as keyof typeof ARTICULATION_SUFFIXES];
      }
    }

    const ornament = MiniNotation.ornamentOf(graces);
    const suffix = MiniNotation.suffixOf({ accent, chance, slur, articulation, ornament });

    if (core === "") {
      errors.push({
        message: `Lonely modifier in \`${token}\`.`,
        hint:
          "`!` accents, `?` marks probability, `^`/`_` make a note staccato/tenuto, `~` slurs it into the next one and `=`/`==` add a drum flam/drag, e.g. `k!`, `5?`, `3~` or `s=`; `.` is a rest.",
      });

      return;
    }

    const alternation = /^<(.+)>$/.exec(core);

    if (alternation !== null) {
      const options = MiniNotation.splitTopLevel(alternation[1] ?? "", " \t").filter((t) => t !== "");

      if (options.length === 0) {
        errors.push({ message: "Empty `< >` alternation.", hint: "Write e.g. `<1 3>` to alternate per bar." });

        return;
      }

      const picked = options[barIndex % options.length] ?? options[0] ?? "";
      MiniNotation.expandToken(`${picked}${suffix}`, offset, length, barIndex, depth + 1, out, errors);

      return;
    }

    const repeat = /^(.+)\*(\d+)$/.exec(core);

    if (repeat !== null) {
      const times = Number(repeat[2]);

      if (!Number.isFinite(times) || times < 1 || times > SCORE_LIMITS.maxRepeat) {
        errors.push({ message: `Repeat \` *${repeat[2]}\` exceeds the limit.`, hint: `Keep \`*n\` at most ${SCORE_LIMITS.maxRepeat}.` });

        return;
      }

      for (let i = 0; i < times; i += 1) {
        MiniNotation.expandToken(`${repeat[1]}${suffix}`, offset + (i * length) / times, length / times, barIndex, depth + 1, out, errors);
      }

      return;
    }

    const euclid = /^(.+)\((\d+),(\d+)\)$/.exec(core);

    if (euclid !== null) {
      const hits = Number(euclid[2]);
      const slots = Number(euclid[3]);

      if (!Number.isFinite(hits) || !Number.isFinite(slots) || slots < 1 || slots > SCORE_LIMITS.maxRepeat || hits > slots) {
        errors.push({ message: `Euclidean \`(${euclid[2]},${euclid[3]})\` is out of range.`, hint: `Use \`(k,n)\` with 0 ≤ k ≤ n ≤ ${SCORE_LIMITS.maxRepeat}, e.g. \`k(3,8)\`.` });

        return;
      }

      for (let i = 0; i < slots; i += 1) {
        const hit = ((i * hits) % slots) < hits;
        MiniNotation.expandToken(hit ? `${euclid[1]}${suffix}` : ".", offset + (i * length) / slots, length / slots, barIndex, depth + 1, out, errors);
      }

      return;
    }

    if (core.startsWith("(")) {
      errors.push({ message: `Bare \`${core}\` has no sound to distribute.`, hint: "Attach Euclidean rhythms to a sound, e.g. `k(3,8)`." });

      return;
    }

    const subdiv = /^\[(.+)\]$/.exec(core);

    if (subdiv !== null) {
      const parts = MiniNotation.splitTopLevel(subdiv[1] ?? "", " \t").filter((t) => t !== "");

      if (parts.length === 0) {
        errors.push({ message: "Empty `[ ]` subdivision.", hint: "Write e.g. `[k s]` to split one step in two." });

        return;
      }

      for (let i = 0; i < parts.length; i += 1) {
        MiniNotation.expandToken(`${parts[i]}${suffix}`, offset + (i * length) / parts.length, length / parts.length, barIndex, depth + 1, out, errors);
      }

      return;
    }

    out.push({ token: core, offset, length, accent, chance, hold: false, articulation, slur, ornament });
  }

  private static splitTopLevel(text: string, separators: string): string[]
  {
    const parts: string[] = [];
    let depth = 0;
    let current = "";

    for (const ch of text) {
      if (ch === "[" || ch === "<") {
        depth += 1;
      }

      if (ch === "]" || ch === ">") {
        depth = Math.max(0, depth - 1);
      }

      if (depth === 0 && separators.includes(ch)) {
        parts.push(current);
        current = "";
        continue;
      }

      current += ch;
    }

    parts.push(current);

    return parts;
  }
}
