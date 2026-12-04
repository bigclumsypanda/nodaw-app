import { SCRATCH_GESTURES } from "../../Expansion/Config/ScratchGestures";
import { ExpansionLimits } from "../../Expansion/Models/ExpansionLimits";
import { ScratchGestureCurves } from "../../Expansion/Models/ScratchGestureCurves";
import type { PerformedScratch } from "../../Expansion/Types/PerformedTypes";
import type { ScratchGesture } from "../../Expansion/Types/ScratchCurves";
import type { ScratchPlacement } from "../../Expansion/Types/ScratchPlacement";
import type { ClipLine, FormEntry, ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { MidiPitch } from "../../Theory/Models/MidiPitch";
import { MiniNotation } from "./MiniNotation";

export class ScratchClipExpander
{
  static collect(clip: ClipLine, entry: FormEntry, placement: ScratchPlacement, scratches: PerformedScratch[], diagnostics: ScoreDiagnostic[], capped: boolean): boolean
  {
    const placed = ScratchClipExpander.expand(clip, entry, placement);

    scratches.push(...placed.scratches);
    diagnostics.push(...placed.diagnostics);

    return placement.budget.remaining <= 0 ? ExpansionLimits.reportCapped(diagnostics, clip.line, capped) : capped;
  }

  static expand(clip: ClipLine, entry: FormEntry, placement: ScratchPlacement): { scratches: PerformedScratch[]; diagnostics: ScoreDiagnostic[] }
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const scratches: PerformedScratch[] = [];

    const report = (diagnostic: ScoreDiagnostic): void => {
      if (!diagnostics.some((known) => known.message === diagnostic.message)) {
        diagnostics.push(diagnostic);
      }
    };

    let current: { gesture: ScratchGesture; onsetTick: number; durationTicks: number } | null = null;

    const place = (): boolean => {
      if (current === null) {
        return true;
      }

      if (placement.budget.remaining <= 0) {
        return false;
      }

      placement.budget.remaining -= 1;
      scratches.push(ScratchClipExpander.scratch(clip, entry, placement, current));
      current = null;

      return true;
    };

    for (let bar = 0; bar < entry.bars && placement.budget.remaining > 0; bar += 1) {
      const parsed = MiniNotation.parse(clip.pattern ?? "", { barIndex: bar });

      for (const problem of parsed.errors) {
        report({ line: clip.line, column: 1, code: "syntax", message: problem.message, hint: problem.hint });
      }

      for (const step of parsed.bars[bar % Math.max(1, parsed.bars.length)]?.steps ?? []) {
        const onsetTick = placement.startTick + bar * placement.barTicks + Math.round(step.offset * placement.barTicks);
        const durationTicks = Math.round(step.length * placement.barTicks);

        if (step.hold) {
          if (current !== null && current.onsetTick + current.durationTicks === onsetTick) {
            current.durationTicks += durationTicks;
          }

          continue;
        }

        if (!place()) {
          return { scratches, diagnostics };
        }

        if (step.token === ".") {
          continue;
        }

        const gesture = SCRATCH_GESTURES.find((name) => name === step.token);

        if (gesture === undefined) {
          report({
            line: clip.line,
            column: 1,
            code: "syntax",
            message: `Unknown scratch gesture \`${step.token}\`.`,
            hint: `Scratch gestures are ${SCRATCH_GESTURES.join(", ")}; \`.\` rests and \`-\` holds the gesture before.`,
          });

          continue;
        }

        current = { gesture, onsetTick, durationTicks };
      }
    }

    place();

    return { scratches, diagnostics };
  }

  private static scratch(clip: ClipLine, entry: FormEntry, placement: ScratchPlacement, hit: { gesture: ScratchGesture; onsetTick: number; durationTicks: number }): PerformedScratch
  {
    const params = clip.params;
    const secondsPerTick = 60 / (placement.tempo * 960);
    const seconds = hit.durationTicks * secondsPerTick;
    const number = (key: string, fallback: number): number => (typeof params[key] === "number" ? params[key] : fallback);
    const curves = ScratchGestureCurves.curves(hit.gesture, { seconds, depth: number("depth", 0.5), speed: number("speed", 1) });

    return {
      track: clip.track,
      section: entry.section,
      occurrence: entry.occurrence,
      onsetTick: hit.onsetTick,
      durationTicks: hit.durationTicks,
      seconds,
      gesture: hit.gesture,
      curves,
      sample: typeof params["sample"] === "string" ? params["sample"] : null,
      notes: ScratchClipExpander.notes(params["notes"], placement.tonicPc),
      stem: typeof params["stem"] === "string" ? params["stem"] : "vocals",
      from: ScratchClipExpander.cue(params["from"], placement.tempo),
      gainDb: number("gain", 0),
      line: clip.line,
    };
  }

  private static notes(value: string | number | boolean | undefined, tonicPc: number): number[]
  {
    const written = typeof value === "string" ? value.split("+").map((token) => MidiPitch.fromAbsolute(token)).filter((midi): midi is number => midi !== null) : [];

    return written.length === 0 ? [60 + tonicPc] : written;
  }

  private static cue(value: string | number | boolean | undefined, tempo: number): number
  {
    if (typeof value === "number") {
      return value;
    }

    if (typeof value === "string" && value.endsWith("b")) {
      return (Number(value.slice(0, -1)) * 60) / tempo;
    }

    return 0;
  }
}
