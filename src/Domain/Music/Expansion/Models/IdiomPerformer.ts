import type { ClipExpandInput } from "../../Expansion/Types/ClipExpansion";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { StringTuning } from "../../Theory/Models/StringTuning";
import { DeterministicRandom } from "./DeterministicRandom";
import { ExpandHelpers } from "./ExpandHelpers";
import { GroovePerformer } from "./GroovePerformer";

export class IdiomPerformer
{
  static strike(input: ClipExpandInput, bar: number, offsetInBar: number, key: string, written: number): { onset: number; velocity: number }
  {
    const placement = GroovePerformer.placement(input, { bar, offsetInBar, strikeKey: key, noteKey: key, velocity: written, lane: GroovePerformer.laneForRole(input.role) });
    const barOffset = bar * input.barTicks + offsetInBar;
    const swing = ExpandHelpers.swingOffset(barOffset, input.barTicks, input.meterNum, GroovePerformer.swing(input), false);

    return { onset: Math.max(input.startTick, input.startTick + barOffset + GroovePerformer.timing(placement) + swing), velocity: GroovePerformer.velocity(placement) };
  }

  static ticksPerMs(input: ClipExpandInput): number
  {
    return (input.tempo / 60_000) * 960;
  }

  static unit(input: ClipExpandInput, key: string, fallback: number): number
  {
    return Math.max(0, Math.min(1, ExpandHelpers.numParam(input.clip.params, key, fallback)));
  }

  static tuning(input: ClipExpandInput, fallback: string, diagnostics: ScoreDiagnostic[]): readonly number[]
  {
    const raw = ExpandHelpers.strParam(input.clip.params, "tuning", fallback);
    const tuning = StringTuning.parse(raw);

    if (tuning !== null) {
      return tuning;
    }

    diagnostics.push({
      line: input.clip.line,
      column: 1,
      code: "syntax",
      message: `Unknown tuning \`${raw}\`; the clip plays \`${fallback}\`.`,
      hint: `Use ${StringTuning.names().join(", ")}, or the open strings low to high like \`d2-a2-d3-g3-b3-e4\`.`,
    });

    return StringTuning.parse(fallback) ?? [];
  }

  static note(
    input: ClipExpandInput,
    note: { id: number; midi: number; onset: number; duration: number; velocity: number; articulation: string | null; stepIndex: number; namespace: string; technique?: string },
  ): NoteEvent
  {
    const midi = Math.max(0, Math.min(127, note.midi));

    return {
      kind: "note",
      id: `e${note.id}`,
      midi,
      onsetTick: note.onset,
      durationTicks: Math.max(1, Math.round(note.duration)),
      velocity: Math.max(1, Math.min(127, Math.round(note.velocity))),
      articulation: note.articulation,
      glide: false,
      source: ExpandHelpers.makeSource(input.track, input.section, input.occurrence, input.variant, input.clip.line, note.stepIndex),
      randomKey: DeterministicRandom.noteKey(note.namespace, note.onset, midi, 0),
      ...(note.technique === undefined ? {} : { technique: note.technique }),
    };
  }

  static articulation(step: { readonly articulation: string | null; readonly accent: boolean }): string | null
  {
    return step.articulation ?? (step.accent ? "accent" : null);
  }
}
