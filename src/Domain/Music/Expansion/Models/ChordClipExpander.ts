import { DeterministicRandom } from "../../Expansion/Models/DeterministicRandom";
import { ExpandHelpers } from "../../Expansion/Models/ExpandHelpers";
import { GroovePerformer } from "../../Expansion/Models/GroovePerformer";
import { MiniNotation } from "../../Expansion/Models/MiniNotation";
import type { ClipExpandInput, ClipExpandOutput } from "../../Expansion/Types/ClipExpansion";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { VoicingEngine } from "../../Theory/Models/VoicingEngine";
import type { VoicingName } from "../../Theory/Types/TheoryTypes";

export class ChordClipExpander
{
  static expand(input: ClipExpandInput): ClipExpandOutput
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const notes: NoteEvent[] = [];
    const params = input.clip.params;
    const voicing = ChordClipExpander.voicingOf(params);
    let previous = voicing === "reset" ? null : input.previousVoicing;
    let eventId = input.eventIdStart;
    let stepCounter = 0;
    const openIndices: number[] = [];

    for (let bar = 0; bar < input.bars && input.eventBudget.remaining > 0; bar += 1) {
      const parsed = MiniNotation.parse(input.clip.pattern ?? "1", { barIndex: bar });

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
        const key = DeterministicRandom.gridKey(namespace, "chord", gridTick);

        if (step.token === ".") {
          openIndices.length = 0;
          continue;
        }

        if (step.token === "-") {
          const extension = Math.round(step.length * input.barTicks);

          for (const heldIndex of openIndices) {
            const held = notes[heldIndex];

            if (held !== undefined && held.kind === "note") {
              notes[heldIndex] = { ...held, durationTicks: held.durationTicks + extension };
            }
          }

          continue;
        }

        openIndices.length = 0;

        if (harmony === undefined || harmony.noChord || harmony.composition === null) {
          continue;
        }

        if (!ExpandHelpers.chanceKeep(key, step.chance, ExpandHelpers.densityOf(params))) {
          continue;
        }

        const voiced = VoicingEngine.voice(harmony.composition.tones, previous === null ? null : [...previous], ChordClipExpander.shapeOf(voicing), harmony.chord?.bassPc ?? null);
        previous = voiced;
        const barOffset = Math.round(bar * input.barTicks + step.offset * input.barTicks);
        const onset = input.startTick + barOffset;
        const swingTicks = ExpandHelpers.swingOffset(barOffset, input.barTicks, input.meterNum, GroovePerformer.swing(input), false);
        const duration = Math.max(1, Math.round(step.length * input.barTicks));

        for (const midi of voiced) {
          const placement = GroovePerformer.placement(input, {
            bar,
            offsetInBar: Math.round(step.offset * input.barTicks),
            strikeKey: key,
            noteKey: `${key}:${midi}`,
            velocity: ExpandHelpers.writtenVelocity(params, step.accent, null),
            lane: GroovePerformer.laneForRole(input.role),
          });

          const actual = Math.max(input.startTick, onset + GroovePerformer.timing(placement) + swingTicks);
          const source = ExpandHelpers.makeSource(input.track, input.section, input.occurrence, input.variant, input.clip.line, stepCounter);
          const randomKey = DeterministicRandom.noteKey(namespace, actual, midi, 0);
          const velocity = GroovePerformer.velocity(placement);
          openIndices.push(notes.length);

          notes.push({
            kind: "note",
            id: `e${eventId}`,
            midi: ExpandHelpers.shiftPitch(params, midi),
            onsetTick: actual,
            durationTicks: duration,
            velocity,
            articulation: step.articulation ?? (step.accent ? "accent" : null),
            glide: false,
            source,
            randomKey,
          });

          ExpandHelpers.spendBudget(input.eventBudget, 1);
          eventId += 1;
        }

        stepCounter += 1;
      }
    }

    return { notes, controls: [], diagnostics, closingVoicing: previous, eventIdNext: eventId, usesGenerator: true };
  }

  private static voicingOf(params: Readonly<Record<string, string | number | boolean>>): VoicingName | "reset"
  {
    const raw = ExpandHelpers.strParam(params, "voicing", "close");

    if (raw === "spread" || raw === "drop2" || raw === "reset") {
      return raw;
    }

    return "close";
  }

  private static shapeOf(voicing: VoicingName | "reset"): VoicingName
  {
    if (voicing === "reset") {
      return "close";
    }

    return voicing;
  }
}
