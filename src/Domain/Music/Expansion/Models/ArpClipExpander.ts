import { DeterministicRandom } from "../../Expansion/Models/DeterministicRandom";
import { ExpandHelpers } from "../../Expansion/Models/ExpandHelpers";
import { GroovePerformer } from "../../Expansion/Models/GroovePerformer";
import { MiniNotation } from "../../Expansion/Models/MiniNotation";
import type { ArpSlot, ClipExpandInput, ClipExpandOutput } from "../../Expansion/Types/ClipExpansion";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import { SCORE_LIMITS } from "../../Score/Config/ScoreLimits";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";

export class ArpClipExpander
{
  static expand(input: ClipExpandInput): ClipExpandOutput
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const notes: NoteEvent[] = [];
    const params = input.clip.params;
    const direction = ExpandHelpers.strParam(params, "direction", "up");
    const rateTicks = ArpClipExpander.rateTicks(ExpandHelpers.strParam(params, "rate", "1/16"));
    const range = Math.max(1, Math.min(4, Math.round(ExpandHelpers.numParam(params, "range", 1))));
    const pass = ExpandHelpers.strParam(params, "pass", "scale");
    let eventId = input.eventIdStart;
    let stepCounter = 0;

    for (let bar = 0; bar < input.bars && input.eventBudget.remaining > 0; bar += 1) {
      const harmony = input.harmonies[bar];

      if (harmony === undefined || harmony.noChord || harmony.composition === null) {
        continue;
      }

      const tones = ArpClipExpander.arpTones(harmony.composition.tones, range);
      const namespace = ExpandHelpers.fillNamespace(input.namespace, input.fillEvery, bar);
      const slots = ArpClipExpander.arpSlots(input, bar, rateTicks, diagnostics);

      for (const slot of slots) {
        if (slot.hold) {
          ArpClipExpander.holdLast(notes, slot.length);
          continue;
        }

        if (slot.rest) {
          continue;
        }

        const key = DeterministicRandom.gridKey(namespace, "arp", Math.round((bar * input.barTicks + slot.offset) / 10));

        if (!ExpandHelpers.chanceKeep(key, slot.chance, ExpandHelpers.densityOf(params))) {
          continue;
        }

        const midi = ExpandHelpers.shiftPitch(params, ArpClipExpander.arpTone(tones, stepCounter, direction, pass));
        const barOffset = Math.round(bar * input.barTicks + slot.offset);
        const onset = input.startTick + barOffset;

        const placement = GroovePerformer.placement(input, {
          bar,
          offsetInBar: Math.round(slot.offset),
          strikeKey: key,
          noteKey: key,
          velocity: ExpandHelpers.writtenVelocity(params, slot.accent, null),
          lane: GroovePerformer.laneForRole(input.role),
        });

        const swingTicks = ExpandHelpers.swingOffset(barOffset, input.barTicks, input.meterNum, GroovePerformer.swing(input), false);
        const actual = Math.max(input.startTick, onset + GroovePerformer.timing(placement) + swingTicks);
        const source = ExpandHelpers.makeSource(input.track, input.section, input.occurrence, input.variant, input.clip.line, stepCounter);
        const velocity = GroovePerformer.velocity(placement);

        notes.push({
          kind: "note",
          id: `e${eventId}`,
          midi,
          onsetTick: actual,
          durationTicks: Math.max(1, slot.length),
          velocity,
          articulation: slot.articulation ?? (slot.accent ? "accent" : null),
          glide: false,
          source,
          randomKey: DeterministicRandom.noteKey(namespace, actual, midi, 0),
        });

        ExpandHelpers.spendBudget(input.eventBudget, 1);
        eventId += 1;
        stepCounter += 1;
      }
    }

    return { notes, controls: [], diagnostics, closingVoicing: input.previousVoicing, eventIdNext: eventId, usesGenerator: true };
  }

  private static holdLast(notes: NoteEvent[], extension: number): void
  {
    const last = notes[notes.length - 1];

    if (last !== undefined && last.kind === "note") {
      notes[notes.length - 1] = { ...last, durationTicks: last.durationTicks + extension };
    }
  }

  private static rateTicks(rate: string): number
  {
    const match = /^(\d+)\/(\d+)$/.exec(rate);

    if (match === null) {
      return 240;
    }

    const num = Number(match[1]);
    const den = Number(match[2]);

    if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0 || num <= 0) {
      return 240;
    }

    return Math.max(30, Math.round((3840 * num) / den));
  }

  private static arpTones(tones: ReadonlyArray<number>, range: number): number[]
  {
    const sorted = [...tones].sort((a, b) => a - b);
    const out: number[] = [];

    for (let oct = 0; oct < range; oct += 1) {
      for (const tone of sorted) {
        out.push(tone + oct * 12);
      }
    }

    return out;
  }

  private static arpSlots(input: ClipExpandInput, bar: number, rateTicks: number, diagnostics: ScoreDiagnostic[]): ArpSlot[]
  {
    const pattern = input.clip.pattern;

    if (pattern === null) {
      const rawCount = Math.max(1, Math.round(input.barTicks / rateTicks));
      const count = Math.min(rawCount, SCORE_LIMITS.maxArpSlotsPerBar);

      if (rawCount > count) {
        diagnostics.push({
          line: input.clip.line,
          column: 1,
          code: "limit-exceeded",
          message: `Arp grid asks for ${rawCount} slots in one bar (limit ${SCORE_LIMITS.maxArpSlotsPerBar}).`,
          hint: "Use a slower `rate=` or a shorter bar.",
        });
      }

      const slots: ArpSlot[] = [];

      for (let i = 0; i < count; i += 1) {
        slots.push({ offset: Math.round((i * input.barTicks) / count), length: Math.round(input.barTicks / count), rest: false, hold: false, accent: false, chance: false, articulation: null });
      }

      return slots;
    }

    const parsed = MiniNotation.parse(pattern, { barIndex: bar });

    for (const problem of parsed.errors) {
      diagnostics.push({ line: input.clip.line, column: 1, code: "syntax", message: problem.message, hint: problem.hint });
    }

    const barSteps = parsed.bars.length === 0 ? null : parsed.bars[bar % parsed.bars.length];

    if (barSteps === undefined || barSteps === null) {
      return [];
    }

    return barSteps.steps.map((step) => ({
      offset: Math.round(step.offset * input.barTicks),
      length: Math.round(step.length * input.barTicks),
      rest: step.token === ".",
      hold: step.token === "-",
      accent: step.accent,
      chance: step.chance,
      articulation: step.articulation,
    }));
  }

  private static arpTone(tones: number[], index: number, direction: string, pass: string): number
  {
    if (tones.length === 0) {
      return 60;
    }

    if (direction === "down") {
      return tones[(tones.length - 1 - (index % tones.length) + tones.length) % tones.length] ?? 60;
    }

    if (direction === "updown") {
      const cycle = tones.length <= 1 ? 1 : (tones.length - 1) * 2;
      let pos = index % cycle;

      if (pos >= tones.length) {
        pos = cycle - pos;
      }

      const tone = tones[pos] ?? 60;

      if (pos === 0 && index > 0 && pass === "chromatic") {
        return tone - 1;
      }

      return tone;
    }

    return tones[index % tones.length] ?? 60;
  }
}
