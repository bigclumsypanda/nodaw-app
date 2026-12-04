import { DeterministicRandom } from "../../Expansion/Models/DeterministicRandom";
import { ExpandHelpers } from "../../Expansion/Models/ExpandHelpers";
import { GroovePerformer } from "../../Expansion/Models/GroovePerformer";
import { MiniNotation } from "../../Expansion/Models/MiniNotation";
import type { ClipExpandInput, ClipExpandOutput } from "../../Expansion/Types/ClipExpansion";
import type { MiniStep } from "../../Expansion/Types/MiniPattern";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { AUTO_ARTICULATION_ROLES, AUTO_STACCATO_MAX_BARS } from "../Config/ArticulationShapes";
import type { NoteSpan } from "../Types/NoteSpan";

export class MelodicClipExpander
{
  static expand(input: ClipExpandInput): ClipExpandOutput
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const notes: NoteEvent[] = [];
    const params = input.clip.params;
    const glide = ExpandHelpers.boolParam(params, "glide", false);
    let eventId = input.eventIdStart;
    let stepCounter = 0;
    let openIndex: number | null = null;
    const spans: NoteSpan[] = [];
    let slurPending = false;

    for (let bar = 0; bar < input.bars && input.eventBudget.remaining > 0; bar += 1) {
      const parsed = MiniNotation.parse(input.clip.pattern ?? "", { barIndex: bar });

      if (parsed.bars.length > input.bars) {
        diagnostics.push({
          line: input.clip.line,
          column: 1,
          code: "pattern-too-long",
          message: `Pattern is longer than its section (${parsed.bars.length} bars for ${input.bars}).`,
          hint: "Shorten the pattern with fewer `|` segments; a shorter pattern loops instead.",
        });
      }

      for (const problem of parsed.errors) {
        diagnostics.push({ line: input.clip.line, column: 1, code: "syntax", message: problem.message, hint: problem.hint });
      }

      const barSteps = parsed.bars.length === 0 ? null : parsed.bars[bar % parsed.bars.length];

      if (barSteps === undefined || barSteps === null) {
        continue;
      }

      const harmony = input.harmonies[bar];

      for (const step of barSteps.steps) {
        const gridTick = Math.round((bar * input.barTicks + step.offset * input.barTicks) / 10);
        const namespace = ExpandHelpers.fillNamespace(input.namespace, input.fillEvery, bar);
        const key = DeterministicRandom.gridKey(namespace, "melody", gridTick);

        if (step.token === ".") {
          openIndex = null;
          slurPending = false;
          continue;
        }

        if (step.token === "-") {
          if (openIndex !== null) {
            const held = notes[openIndex];

            const span = spans[openIndex];

            if (held !== undefined && held.kind === "note" && span !== undefined) {
              notes[openIndex] = { ...held, durationTicks: held.durationTicks + Math.round(step.length * input.barTicks) };
              spans[openIndex] = { ...span, end: span.end + step.length, held: true };
            }
          }

          continue;
        }

        openIndex = null;

        if (harmony === undefined) {
          continue;
        }

        if (!ExpandHelpers.chanceKeep(key, step.chance, ExpandHelpers.densityOf(params))) {
          continue;
        }

        const pitch = ExpandHelpers.resolveStepPitch(step.token, harmony, input.tonicPc, input.mode, input.degreesMajor);

        if (!pitch.ok) {
          diagnostics.push({ line: input.clip.line, column: 1, code: "impossible-reference", message: pitch.message, hint: pitch.hint });
          continue;
        }

        const barOffset = Math.round(bar * input.barTicks + step.offset * input.barTicks);
        const onset = input.startTick + barOffset;
        const midi = ExpandHelpers.shiftPitch(params, pitch.midi);

        const placement = GroovePerformer.placement(input, {
          bar,
          offsetInBar: Math.round(step.offset * input.barTicks),
          strikeKey: key,
          noteKey: key,
          velocity: ExpandHelpers.writtenVelocity(params, step.accent, null),
          lane: GroovePerformer.laneForRole(input.role),
        });

        const swingTicks = ExpandHelpers.swingOffset(barOffset, input.barTicks, input.meterNum, GroovePerformer.swing(input), false);
        const actual = Math.max(input.startTick, onset + GroovePerformer.timing(placement) + swingTicks);
        const source = ExpandHelpers.makeSource(input.track, input.section, input.occurrence, input.variant, input.clip.line, stepCounter);
        const velocity = GroovePerformer.velocity(placement);
        const duration = Math.max(1, Math.round(step.length * input.barTicks));
        const articulation = MelodicClipExpander.markedArticulation(step, slurPending);
        openIndex = notes.length;
        slurPending = step.slur;
        spans.push({ start: bar + step.offset, end: bar + step.offset + step.length, held: false, marked: articulation !== null });

        notes.push({
          kind: "note",
          id: `e${eventId}`,
          midi,
          onsetTick: actual,
          durationTicks: duration,
          velocity,
          articulation,
          glide,
          source,
          randomKey: DeterministicRandom.noteKey(namespace, actual, midi, 0),
        });

        ExpandHelpers.spendBudget(input.eventBudget, 1);
        eventId += 1;
        stepCounter += 1;
      }
    }

    const articulated = MelodicClipExpander.autoArticulates(input) ? MelodicClipExpander.autoArticulate(notes, spans) : notes;

    return { notes: articulated, controls: [], diagnostics, closingVoicing: input.previousVoicing, eventIdNext: eventId, usesGenerator: true };
  }

  private static markedArticulation(step: MiniStep, slurredInto: boolean): string | null
  {
    if (step.articulation !== null) {
      return step.articulation;
    }

    if (slurredInto) {
      return "legato";
    }

    return step.accent ? "accent" : null;
  }

  private static autoArticulates(input: ClipExpandInput): boolean
  {
    const mode = input.clip.params["phrasing"];

    if (mode === "auto") {
      return true;
    }

    return mode !== "off" && AUTO_ARTICULATION_ROLES.includes(input.role);
  }

  private static autoArticulate(notes: readonly NoteEvent[], spans: readonly NoteSpan[]): NoteEvent[]
  {
    return notes.map((note, index) => {
      const span = spans[index];
      const next = notes[index + 1];
      const nextSpan = spans[index + 1];

      if (span === undefined || span.marked || note.kind !== "note") {
        return note;
      }

      if (span.held) {
        return { ...note, articulation: "tenuto" };
      }

      const short = span.end - span.start <= AUTO_STACCATO_MAX_BARS + 1e-9;
      const repeated = next !== undefined && next.kind === "note" && next.midi === note.midi && nextSpan !== undefined && Math.abs(nextSpan.start - span.end) < 1e-9;

      return short && repeated ? { ...note, articulation: "staccato" } : note;
    });
  }
}
