import type { Score, ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { FITTED_GROOVES } from "../Config/GrooveFitData";
import { BASS_LAG_SIXTEENTHS, FEEL_OFF, HAND_GROOVES, SWING_FEELS } from "../Config/GrooveTemplatesData";
import type { GrooveLane } from "../Types/GrooveLane";
import type { GrooveLaneShape, GrooveTemplate } from "../Types/GrooveTemplate";

export class GrooveLibrary
{
  static readonly TEMPLATES: Readonly<Record<string, GrooveTemplate>> = { ...HAND_GROOVES, ...FITTED_GROOVES };

  static names(): string[]
  {
    return Object.keys(GrooveLibrary.TEMPLATES);
  }

  static template(name: string): GrooveTemplate | null
  {
    return Object.hasOwn(GrooveLibrary.TEMPLATES, name) ? GrooveLibrary.TEMPLATES[name] ?? null : null;
  }

  static diagnostics(score: Score): ScoreDiagnostic[]
  {
    return [...GrooveLibrary.unknownFeels(score), ...GrooveLibrary.ignoredSwings(score)];
  }

  private static unknownFeels(score: Score): ScoreDiagnostic[]
  {
    const known = new Set([...GrooveLibrary.names(), FEEL_OFF]);
    const named: Array<{ name: string; line: number }> = [];

    if (score.header.feel !== null) {
      named.push({ name: score.header.feel, line: score.header.line });
    }

    for (const clip of score.clips) {
      const feel = clip.params["feel"];

      if (typeof feel === "string") {
        named.push({ name: feel, line: clip.line });
      }
    }

    return named.filter((entry) => !known.has(entry.name)).map((entry) => ({
      line: entry.line,
      column: 1,
      code: "syntax",
      message: `Unknown feel \`${entry.name}\`; the part plays straight.`,
      hint: `Use one of ${[...known].map((name) => `\`${name}\``).join(", ")}.`,
    }));
  }

  private static ignoredSwings(score: Score): ScoreDiagnostic[]
  {
    const ignored: Array<{ feel: string; line: number }> = [];
    const headerSwings = score.header.swing > 0;
    const headerFeel = score.header.feel;

    if (headerSwings && headerFeel !== null && Object.hasOwn(SWING_FEELS, headerFeel)) {
      ignored.push({ feel: headerFeel, line: score.header.line });
    }

    for (const clip of score.clips) {
      const clipFeel = clip.params["feel"];
      const clipSwing = clip.params["swing"];
      const feel = typeof clipFeel === "string" ? clipFeel : headerFeel;
      const swings = typeof clipSwing === "number" ? clipSwing > 0 : headerSwings && typeof clipFeel === "string";

      if (swings && feel !== null && Object.hasOwn(SWING_FEELS, feel)) {
        ignored.push({ feel, line: clip.line });
      }
    }

    return ignored.map((entry) => ({
      line: entry.line,
      column: 1,
      code: "syntax",
      message: `\`swing=\` is ignored under \`feel=${entry.feel}\`.`,
      hint: "A swing feel already swings; remove `swing=` or pick a straight feel.",
    }));
  }

  static shape(template: GrooveTemplate, lane: GrooveLane): GrooveLaneShape | null
  {
    switch (lane) {
      case "kick":
      case "snare":
      case "hat":
      case "perc":
        return template.lanes[lane] ?? template.fallback ?? null;

      case "bass":
        return GrooveLibrary.lagged(template.lanes.kick ?? template.fallback ?? null);

      case "comp":
      case "lead":
        return template.lanes.hat ?? template.fallback ?? null;
    }
  }

  private static lagged(shape: GrooveLaneShape | null): GrooveLaneShape | null
  {
    if (shape === null) {
      return null;
    }

    return { offsets: shape.offsets.map((offset) => offset + BASS_LAG_SIXTEENTHS), velocity: shape.velocity };
  }
}
