import type { BarHarmony, ClipExpandInput, ClipExpandOutput } from "../../Expansion/Types/ClipExpansion";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { MidiPitch } from "../../Theory/Models/MidiPitch";
import { VoicingEngine } from "../../Theory/Models/VoicingEngine";
import type { VoicingName } from "../../Theory/Types/TheoryTypes";
import { PIANO_LEFT_HAND_LOW, PIANO_LEFT_HANDS, PIANO_RIGHT_HAND_LOW, PIANO_ROLL_MS, PIANO_VELOCITY } from "../Config/IdiomData";
import { ClipPatternReader } from "./ClipPatternReader";
import { DeterministicRandom } from "./DeterministicRandom";
import { ExpandHelpers } from "./ExpandHelpers";
import { IdiomPerformer } from "./IdiomPerformer";

export class PianoClipExpander
{
  static expand(input: ClipExpandInput): ClipExpandOutput
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const notes: NoteEvent[] = [];
    const params = input.clip.params;
    const voicing = PianoClipExpander.voicing(params);
    const leftHand = PianoClipExpander.leftHand(input, diagnostics);
    const register = MidiPitch.fromAbsolute(ExpandHelpers.strParam(params, "register", "")) ?? PIANO_RIGHT_HAND_LOW;
    const rollMs = PianoClipExpander.rollMs(input);
    let previous = ExpandHelpers.strParam(params, "voicing", "") === "reset" ? null : input.previousVoicing;
    let eventId = input.eventIdStart;
    let stepIndex = 0;
    const open: number[] = [];

    const push = (note: Parameters<typeof IdiomPerformer.note>[1]): number => {
      ExpandHelpers.spendBudget(input.eventBudget, 1);
      eventId += 1;

      return notes.push(IdiomPerformer.note(input, note)) - 1;
    };

    for (let bar = 0; bar < input.bars && input.eventBudget.remaining > 0; bar += 1) {
      const harmony = input.harmonies[bar];
      const namespace = ExpandHelpers.fillNamespace(input.namespace, input.fillEvery, bar);
      const tones = harmony?.composition?.tones ?? null;

      if (harmony !== undefined && !harmony.noChord && harmony.chord !== null) {
        for (const figure of PianoClipExpander.leftHandFigure(input, harmony, leftHand)) {
          const key = DeterministicRandom.gridKey(namespace, "piano-lh", Math.round((bar * input.barTicks + figure.offset) / 10));
          const strike = IdiomPerformer.strike(input, bar, figure.offset, key, ExpandHelpers.writtenVelocity(params, false, null));

          for (const midi of figure.midis) {
            push({
              id: eventId,
              midi: ExpandHelpers.shiftPitch(params, midi),
              onset: strike.onset,
              duration: figure.length,
              velocity: strike.velocity * PIANO_VELOCITY.leftHand,
              articulation: null,
              stepIndex,
              namespace,
            });
          }
        }
      }

      for (const step of ClipPatternReader.bar(input, input.clip.pattern ?? "1", bar, diagnostics)?.steps ?? []) {
        const offsetInBar = Math.round(step.offset * input.barTicks);
        const key = DeterministicRandom.gridKey(namespace, "piano", Math.round((bar * input.barTicks + offsetInBar) / 10));
        const length = Math.round(step.length * input.barTicks);

        if (step.token === "-") {
          for (const index of open) {
            const held = notes[index];

            if (held !== undefined) {
              notes[index] = { ...held, durationTicks: held.durationTicks + length };
            }
          }

          continue;
        }

        open.length = 0;

        if (step.token === "." || tones === null || !ExpandHelpers.chanceKeep(key, step.chance, ExpandHelpers.densityOf(params))) {
          continue;
        }

        const voiced = PianoClipExpander.place(VoicingEngine.voice(tones, previous, voicing, null), register);
        const strike = IdiomPerformer.strike(input, bar, offsetInBar, key, ExpandHelpers.writtenVelocity(params, step.accent, null));
        const rollTicks = rollMs * IdiomPerformer.ticksPerMs(input);

        previous = voiced;

        voiced.forEach((midi, order) => {
          const onset = strike.onset + Math.round(voiced.length < 2 ? 0 : (rollTicks * order) / (voiced.length - 1));
          const top = order === voiced.length - 1 && voiced.length > 1;

          open.push(push({
            id: eventId,
            midi: ExpandHelpers.shiftPitch(params, midi),
            onset,
            duration: Math.max(1, length - (onset - strike.onset)),
            velocity: strike.velocity * (top ? PIANO_VELOCITY.topVoice : 1),
            articulation: IdiomPerformer.articulation(step),
            stepIndex,
            namespace,
          }));
        });

        stepIndex += 1;
      }
    }

    return { notes, controls: [], diagnostics, closingVoicing: previous, eventIdNext: eventId, usesGenerator: true };
  }

  private static place(voiced: readonly number[], register: number): number[]
  {
    const lowest = voiced[0] ?? register;
    const shift = Math.ceil((register - lowest) / 12) * 12;

    return voiced.map((midi) => midi + shift);
  }

  private static leftHandFigure(input: ClipExpandInput, harmony: BarHarmony, figure: (typeof PIANO_LEFT_HANDS)[number]): Array<{ offset: number; length: number; midis: number[] }>
  {
    const chord = harmony.chord;
    const bassPc = chord?.bassPc ?? chord?.rootPc ?? 0;
    const root = PIANO_LEFT_HAND_LOW + MidiPitch.pc(bassPc - PIANO_LEFT_HAND_LOW);
    const fifth = root + 7;
    const bar = input.barTicks;

    switch (figure) {
      case "none":
        return [];
      case "root":
        return [{ offset: 0, length: bar, midis: [root] }];
      case "octave":
        return [{ offset: 0, length: bar, midis: [root, root + 12] }];
      case "fifth":
        return [{ offset: 0, length: bar / 2, midis: [root] }, { offset: Math.round(bar / 2), length: bar / 2, midis: [fifth] }];

      default: {
        const beats = Math.max(1, input.meterNum);
        const cycle = [root, fifth, root + 12, fifth];

        return Array.from({ length: beats }, (_, beat) => ({ offset: Math.round((beat * bar) / beats), length: bar / beats, midis: [cycle[beat % cycle.length] ?? root] }));
      }
    }
  }

  private static leftHand(input: ClipExpandInput, diagnostics: ScoreDiagnostic[]): (typeof PIANO_LEFT_HANDS)[number]
  {
    const raw = ExpandHelpers.strParam(input.clip.params, "lh", "octave");

    if ((PIANO_LEFT_HANDS as readonly string[]).includes(raw)) {
      return raw as (typeof PIANO_LEFT_HANDS)[number];
    }

    diagnostics.push({
      line: input.clip.line,
      column: 1,
      code: "syntax",
      message: `Unknown left hand \`${raw}\`; the clip plays \`octave\`.`,
      hint: `Use lh=${PIANO_LEFT_HANDS.join("|")}.`,
    });

    return "octave";
  }

  private static rollMs(input: ClipExpandInput): number
  {
    const roll = IdiomPerformer.unit(input, "roll", 0);

    return roll === 0 ? 0 : PIANO_ROLL_MS.min + (PIANO_ROLL_MS.max - PIANO_ROLL_MS.min) * roll;
  }

  private static voicing(params: Readonly<Record<string, string | number | boolean>>): VoicingName
  {
    const raw = ExpandHelpers.strParam(params, "voicing", "close");

    return raw === "spread" || raw === "drop2" ? raw : "close";
  }
}
