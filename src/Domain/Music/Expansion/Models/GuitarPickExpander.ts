import type { ClipExpandInput, ClipExpandOutput } from "../../Expansion/Types/ClipExpansion";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import type { FretboardVoicing } from "../../Theory/Types/FretboardVoicing";
import { PICK_PATTERNS, RING_BARS } from "../Config/IdiomData";
import { ClipPatternReader } from "./ClipPatternReader";
import { DeterministicRandom } from "./DeterministicRandom";
import { ExpandHelpers } from "./ExpandHelpers";
import { FretboardShapeChain } from "./FretboardShapeChain";
import { IdiomPerformer } from "./IdiomPerformer";
import { StringRinger } from "./StringRinger";

export class GuitarPickExpander
{
  private static readonly FINGERS = ["p", "t", "i", "m", "a"] as const;

  static expand(input: ClipExpandInput): ClipExpandOutput
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const notes: NoteEvent[] = [];
    const shapes = new FretboardShapeChain(IdiomPerformer.tuning(input, "standard", diagnostics));
    const ringer = new StringRinger(notes);
    const pattern = input.clip.pattern ?? GuitarPickExpander.preset(input, diagnostics);
    const clipEnd = input.startTick + input.bars * input.barTicks;
    let eventId = input.eventIdStart;
    let stepIndex = 0;

    for (let bar = 0; bar < input.bars && input.eventBudget.remaining > 0; bar += 1) {
      const steps = ClipPatternReader.bar(input, pattern, bar, diagnostics)?.steps ?? [];
      const harmony = input.harmonies[bar];
      const shape = shapes.shape(harmony);
      const namespace = ExpandHelpers.fillNamespace(input.namespace, input.fillEvery, bar);

      for (const step of steps) {
        const offsetInBar = Math.round(step.offset * input.barTicks);
        const key = DeterministicRandom.gridKey(namespace, "pick", Math.round((bar * input.barTicks + offsetInBar) / 10));

        if (step.token === "-") {
          continue;
        }

        if (step.token === "." || shape === null) {
          ringer.damp(input.startTick + bar * input.barTicks + offsetInBar);
          continue;
        }

        const fingers = step.token.split("+");

        if (fingers.some((finger) => !(GuitarPickExpander.FINGERS as readonly string[]).includes(finger))) {
          GuitarPickExpander.reportFinger(input, step.token, diagnostics);
          continue;
        }

        if (!ExpandHelpers.chanceKeep(key, step.chance, ExpandHelpers.densityOf(input.clip.params))) {
          continue;
        }

        const strike = IdiomPerformer.strike(input, bar, offsetInBar, key, ExpandHelpers.writtenVelocity(input.clip.params, step.accent, null));
        const staccato = step.articulation === "staccato";

        ringer.keepChordTones(FretboardShapeChain.pitchClasses(harmony), strike.onset);

        for (const string of new Set(fingers.map((finger) => GuitarPickExpander.stringOf(finger, shape)))) {
          const thumb = string <= 1;
          const duration = staccato ? step.length * input.barTicks : Math.min(RING_BARS * input.barTicks, clipEnd - strike.onset);

          const index = notes.push(IdiomPerformer.note(input, {
            id: eventId,
            midi: ExpandHelpers.shiftPitch(input.clip.params, shape.midis[string] ?? 0),
            onset: strike.onset,
            duration,
            velocity: strike.velocity * (thumb ? 1 : 0.9),
            articulation: IdiomPerformer.articulation(step),
            stepIndex,
            namespace,
          })) - 1;

          ringer.strike(shape.strings[string] ?? string, index);
          ExpandHelpers.spendBudget(input.eventBudget, 1);
          eventId += 1;
        }

        stepIndex += 1;
      }
    }

    return { notes, controls: [], diagnostics, closingVoicing: input.previousVoicing, eventIdNext: eventId, usesGenerator: true };
  }

  private static stringOf(finger: string, shape: FretboardVoicing): number
  {
    const count = shape.midis.length;
    const top = (fromTop: number): number => Math.max(Math.min(2, count - 1), count - fromTop);

    switch (finger) {
      case "p":
        return 0;
      case "t":
        return Math.min(1, count - 1);
      case "i":
        return top(3);
      case "m":
        return top(2);
      default:
        return top(1);
    }
  }

  private static preset(input: ClipExpandInput, diagnostics: ScoreDiagnostic[]): string
  {
    const name = ExpandHelpers.strParam(input.clip.params, "pick", "travis");

    if (Object.hasOwn(PICK_PATTERNS, name)) {
      return PICK_PATTERNS[name as keyof typeof PICK_PATTERNS];
    }

    diagnostics.push({
      line: input.clip.line,
      column: 1,
      code: "syntax",
      message: `Unknown picking preset \`${name}\`; the clip plays \`travis\`.`,
      hint: `Use ${Object.keys(PICK_PATTERNS).join(", ")}, or write the fingers as the pattern (\`p m t i\`).`,
    });

    return PICK_PATTERNS.travis;
  }

  private static reportFinger(input: ClipExpandInput, token: string, diagnostics: ScoreDiagnostic[]): void
  {
    const message = `Picking step \`${token}\` names no finger.`;

    if (!diagnostics.some((known) => known.message === message)) {
      diagnostics.push({
        line: input.clip.line,
        column: 1,
        code: "syntax",
        message,
        hint: "Picking patterns use `p` (bass), `t` (alternate bass), `i m a` (top strings), `p+a` (pinch), `.` and `-`.",
      });
    }
  }
}
