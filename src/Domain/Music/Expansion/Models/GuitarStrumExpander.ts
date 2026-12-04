import type { ClipExpandInput, ClipExpandOutput } from "../../Expansion/Types/ClipExpansion";
import type { MiniStep } from "../../Expansion/Types/MiniPattern";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import type { FretboardVoicing } from "../../Theory/Types/FretboardVoicing";
import { ARTICULATION_SHAPES } from "../Config/ArticulationShapes";
import { DEFAULT_STRUM_PATTERN, MUTED_STROKE_MS, RING_BARS, STROKE_VELOCITY, STRUM_REFERENCE_BPM, STRUM_SPREAD_MS, UPSTROKE_STRINGS } from "../Config/IdiomData";
import { ClipPatternReader } from "./ClipPatternReader";
import { DeterministicRandom } from "./DeterministicRandom";
import { ExpandHelpers } from "./ExpandHelpers";
import { FretboardShapeChain } from "./FretboardShapeChain";
import { IdiomPerformer } from "./IdiomPerformer";
import { StringRinger } from "./StringRinger";

export class GuitarStrumExpander
{
  static expand(input: ClipExpandInput): ClipExpandOutput
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const notes: NoteEvent[] = [];
    const shapes = new FretboardShapeChain(IdiomPerformer.tuning(input, "standard", diagnostics));
    const ringer = new StringRinger(notes);
    const clipEnd = input.startTick + input.bars * input.barTicks;
    let eventId = input.eventIdStart;
    let stepIndex = 0;

    for (let bar = 0; bar < input.bars && input.eventBudget.remaining > 0; bar += 1) {
      const steps = ClipPatternReader.bar(input, input.clip.pattern ?? DEFAULT_STRUM_PATTERN, bar, diagnostics)?.steps ?? [];
      const harmony = input.harmonies[bar];
      const shape = shapes.shape(harmony);
      const namespace = ExpandHelpers.fillNamespace(input.namespace, input.fillEvery, bar);

      for (const step of steps) {
        const offsetInBar = Math.round(step.offset * input.barTicks);
        const written = input.startTick + bar * input.barTicks + offsetInBar;
        const key = DeterministicRandom.gridKey(namespace, "strum", Math.round((bar * input.barTicks + offsetInBar) / 10));

        if (step.token === "-") {
          continue;
        }

        if (step.token === "." || shape === null) {
          ringer.damp(written);
          continue;
        }

        if (!["d", "u", "x"].includes(step.token)) {
          GuitarStrumExpander.reportStroke(input, step.token, diagnostics);
          continue;
        }

        if (!ExpandHelpers.chanceKeep(key, step.chance, ExpandHelpers.densityOf(input.clip.params))) {
          continue;
        }

        const strike = IdiomPerformer.strike(input, bar, offsetInBar, key, ExpandHelpers.writtenVelocity(input.clip.params, step.accent, null));
        const stroke = GuitarStrumExpander.stroke(input, step, shape, strike, clipEnd);

        ringer.keepChordTones(FretboardShapeChain.pitchClasses(harmony), strike.onset);

        if (step.token === "x") {
          ringer.damp(strike.onset);
        }

        for (const string of stroke) {
          const index = notes.push(IdiomPerformer.note(input, { ...string, id: eventId, stepIndex, namespace })) - 1;

          if (string.rings) {
            ringer.strike(string.string, index);
          } else {
            ringer.stop(string.string, string.onset);
          }

          ExpandHelpers.spendBudget(input.eventBudget, 1);
          eventId += 1;
        }

        stepIndex += 1;
      }
    }

    return { notes, controls: [], diagnostics, closingVoicing: input.previousVoicing, eventIdNext: eventId, usesGenerator: true };
  }

  private static stroke(input: ClipExpandInput, step: MiniStep, shape: FretboardVoicing, strike: { onset: number; velocity: number }, clipEnd: number)
  {
    const up = step.token === "u";
    const muted = step.token === "x";
    const order = shape.midis.map((midi, index) => ({ midi, string: shape.strings[index] ?? index }));
    const strings = up ? order.slice(-UPSTROKE_STRINGS).reverse() : order;
    const ticksPerMs = IdiomPerformer.ticksPerMs(input);
    const spread = GuitarStrumExpander.spreadMs(input) * (up ? 0.8 : 1) * ticksPerMs;
    const stepTicks = Math.max(1, Math.round(step.length * input.barTicks));
    const staccato = step.articulation === "staccato";
    const mutedTicks = Math.round((MUTED_STROKE_MS * ticksPerMs) / ARTICULATION_SHAPES.mute.gate);

    return strings.map((string, order) => {
      const onset = strike.onset + Math.round(strings.length < 2 ? 0 : (spread * order) / (strings.length - 1));
      const scale = (up ? STROKE_VELOCITY.up : 1) * (muted ? STROKE_VELOCITY.muted : 1) * STROKE_VELOCITY.perString ** order;
      const ring = Math.min(RING_BARS * input.barTicks, clipEnd - onset);
      let duration = ring;

      if (muted) {
        duration = Math.min(mutedTicks, stepTicks);
      } else if (staccato) {
        duration = stepTicks;
      }

      return {
        midi: ExpandHelpers.shiftPitch(input.clip.params, string.midi),
        string: string.string,
        onset,
        duration,
        velocity: strike.velocity * scale,
        articulation: muted ? "mute" : IdiomPerformer.articulation(step),
        rings: !muted && !staccato,
      };
    });
  }

  private static spreadMs(input: ClipExpandInput): number
  {
    const speed = IdiomPerformer.unit(input, "strum.speed", 0.5);
    const tempoScale = Math.max(0.7, Math.min(1.3, STRUM_REFERENCE_BPM / Math.max(1, input.tempo)));
    const spread = (STRUM_SPREAD_MS.slow + (STRUM_SPREAD_MS.fast - STRUM_SPREAD_MS.slow) * speed) * tempoScale;

    return Math.max(STRUM_SPREAD_MS.fast, Math.min(STRUM_SPREAD_MS.slow, spread));
  }

  private static reportStroke(input: ClipExpandInput, token: string, diagnostics: ScoreDiagnostic[]): void
  {
    const message = `Strum stroke \`${token}\` is not a stroke.`;

    if (!diagnostics.some((known) => known.message === message)) {
      diagnostics.push({
        line: input.clip.line,
        column: 1,
        code: "syntax",
        message,
        hint: "Strum patterns use `d` (down), `u` (up), `x` (muted), `.` (damp) and `-` (let ring), e.g. `d . d u . u d u`.",
      });
    }
  }
}
