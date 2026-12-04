import { AbcParser } from "../../Expansion/Models/AbcParser";
import { DeterministicRandom } from "../../Expansion/Models/DeterministicRandom";
import { ExpandHelpers } from "../../Expansion/Models/ExpandHelpers";
import { GroovePerformer } from "../../Expansion/Models/GroovePerformer";
import { NotesClipLoop } from "../../Expansion/Models/NotesClipLoop";
import { NotesParser } from "../../Expansion/Models/NotesParser";
import type { ClipExpandInput, ClipExpandOutput } from "../../Expansion/Types/ClipExpansion";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { ARTICULATION_SHAPES } from "../Config/ArticulationShapes";
import { PLAYING_TECHNIQUES } from "../Config/PlayingTechniques";
import type { ArticulationName } from "../Types/ArticulationName";
import type { ArticulationShape } from "../Types/ArticulationShape";
import type { ParsedNoteToken } from "../Types/ParsedNotes";

export class ExplicitClipExpander
{
  static expand(input: ClipExpandInput): ClipExpandOutput
  {
    if (input.clip.kind === "abc") {
      return ExplicitClipExpander.expandAbc(input);
    }

    return ExplicitClipExpander.expandNotes(input);
  }

  private static expandNotes(input: ClipExpandInput): ClipExpandOutput
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const notes: NoteEvent[] = [];
    const params = input.clip.params;
    const frozen = ExpandHelpers.boolParam(params, "performed", false);
    const parsed = NotesParser.parse(input.clip.pattern ?? "", 3840);

    for (const problem of parsed.errors) {
      diagnostics.push({ line: input.clip.line, column: 1, code: "syntax", message: problem.message, hint: problem.hint });
    }

    for (const name of ExplicitClipExpander.unknownArticulations(parsed.notes)) {
      diagnostics.push({
        line: input.clip.line,
        column: 1,
        code: "syntax",
        message: `Unknown articulation \`${name}\`; the note plays without it.`,
        hint: `Use one of ${Object.keys(ARTICULATION_SHAPES).map((known) => `\`${known}\``).join(", ")}, or a recorded technique (${PLAYING_TECHNIQUES.map((known) => `\`${known}\``).join(", ")}).`,
      });
    }

    const segments = parsed.barTicks.length;

    if (segments > input.bars) {
      diagnostics.push({
        line: input.clip.line,
        column: 1,
        code: "pattern-too-long",
        message: `Notes span ${segments} bars but the section has ${input.bars}.`,
        hint: "Shorten the `notes` line (a shorter one repeats over the section) or split it with an occurrence override.",
      });
    }

    let eventId = input.eventIdStart;
    let stepCounter = 0;
    const orderSeen = new Map<string, number>();
    const refused = new Set<string>();
    const repeats = !frozen && ExplicitClipExpander.repeats(input.clip.params["repeat"]);

    for (const placement of NotesClipLoop.place(parsed, { bars: input.bars, barTicks: input.barTicks, repeats })) {
      if (input.eventBudget.remaining <= 0 || input.harmonies.length === 0) {
        break;
      }

      const note = placement.token;
      const harmony = input.harmonies[placement.bar % input.harmonies.length];

      if (harmony === undefined) {
        continue;
      }

      for (const pitchToken of note.pitchTokens) {
        if (input.eventBudget.remaining <= 0) {
          break;
        }

        const pitch = ExpandHelpers.resolveStepPitch(pitchToken, harmony, input.tonicPc, input.mode, input.degreesMajor);

        if (!pitch.ok) {
          ExpandHelpers.spendBudget(input.eventBudget, 1);

          if (!refused.has(pitch.message)) {
            refused.add(pitch.message);
            diagnostics.push({ line: input.clip.line, column: 1, code: "impossible-reference", message: pitch.message, hint: pitch.hint });
          }

          continue;
        }

        const midi = ExpandHelpers.shiftPitch(params, pitch.midi);
        const onset = input.startTick + placement.offsetTicks;
        const namespace = input.namespace;
        const order = ExplicitClipExpander.duplicateOrder(orderSeen, onset, midi);
        const randomKey = DeterministicRandom.noteKey(namespace, onset, midi, order);
        const velocity = ExplicitClipExpander.velocity(input, { note, randomKey, frozen });
        const source = ExpandHelpers.makeSource(input.track, input.section, input.occurrence, input.variant, input.clip.line, stepCounter);

        notes.push({
          kind: "note",
          id: `e${eventId}`,
          midi,
          onsetTick: onset,
          durationTicks: Math.max(1, placement.durationTicks),
          velocity,
          articulation: note.articulation,
          glide: false,
          source,
          randomKey,
          ...(note.technique === null ? {} : { technique: note.technique }),
          ...(note.velocity === null ? {} : { velocityWritten: true as const }),
        });

        ExpandHelpers.spendBudget(input.eventBudget, 1);
        eventId += 1;
        stepCounter += 1;
      }
    }

    return { notes, controls: [], diagnostics, closingVoicing: input.previousVoicing, eventIdNext: eventId, usesGenerator: !frozen };
  }

  private static unknownArticulations(notes: readonly ParsedNoteToken[]): string[]
  {
    const names = notes.map((note) => note.articulation).filter((name): name is string => name !== null && !Object.hasOwn(ARTICULATION_SHAPES, name));

    return [...new Set(names)];
  }

  // A written `vNN` is the played velocity: re-applying humanize or articulation shaping would compound on every edit.
  private static velocity(input: ClipExpandInput, played: { note: ParsedNoteToken; randomKey: string; frozen: boolean }): number
  {
    const params = input.clip.params;

    if (played.note.velocity !== null) {
      return played.note.velocity;
    }

    if (played.frozen) {
      return ExpandHelpers.baseVelocity(params);
    }

    return ExplicitClipExpander.shaped(ExplicitClipExpander.humanized(input, played.randomKey), played.note.articulation);
  }

  private static humanized(input: ClipExpandInput, key: string): number
  {
    const placement = GroovePerformer.placement(input, { bar: 0, offsetInBar: 0, strikeKey: key, noteKey: key, velocity: ExpandHelpers.baseVelocity(input.clip.params), lane: null });

    return GroovePerformer.velocity(placement);
  }

  private static shaped(velocity: number, articulation: string | null): number
  {
    const shape = ExplicitClipExpander.shapeOf(articulation);

    if (shape === null) {
      return velocity;
    }

    return Math.max(1, Math.min(127, Math.round((velocity + shape.velocityAdd) * shape.velocityScale)));
  }

  private static shapeOf(articulation: string | null): ArticulationShape | null
  {
    if (articulation === null || !Object.hasOwn(ARTICULATION_SHAPES, articulation)) {
      return null;
    }

    return ARTICULATION_SHAPES[articulation as ArticulationName];
  }

  private static expandAbc(input: ClipExpandInput): ClipExpandOutput
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const notes: NoteEvent[] = [];
    const params = input.clip.params;
    const parsed = AbcParser.parse(input.clip.pattern ?? "");

    for (const problem of parsed.errors) {
      diagnostics.push({ line: input.clip.line, column: 1, code: "syntax", message: problem.message, hint: problem.hint });
    }

    let eventId = input.eventIdStart;
    let stepCounter = 0;
    let offset = 0;
    const orderSeen = new Map<string, number>();

    for (const token of parsed.tokens) {
      if (input.eventBudget.remaining <= 0) {
        break;
      }

      const midi = ExpandHelpers.shiftPitch(params, AbcParser.toMidi(token, input.tonicPc));
      const duration = Math.max(1, Math.round(token.lengthWhole * 3840));
      const onset = input.startTick + offset;
      const namespace = input.namespace;
      const order = ExplicitClipExpander.duplicateOrder(orderSeen, onset, midi);
      const randomKey = DeterministicRandom.noteKey(namespace, onset, midi, order);
      const velocity = ExplicitClipExpander.humanized(input, randomKey);
      const source = ExpandHelpers.makeSource(input.track, input.section, input.occurrence, input.variant, input.clip.line, stepCounter);
      notes.push({ kind: "note", id: `e${eventId}`, midi, onsetTick: onset, durationTicks: duration, velocity, articulation: null, glide: false, source, randomKey });
      ExpandHelpers.spendBudget(input.eventBudget, 1);
      eventId += 1;
      stepCounter += 1;
      offset += duration;
    }

    return { notes, controls: [], diagnostics, closingVoicing: input.previousVoicing, eventIdNext: eventId, usesGenerator: true };
  }

  private static repeats(value: string | number | boolean | undefined): boolean
  {
    return value !== "off" && value !== false && value !== "false";
  }

  private static duplicateOrder(seen: Map<string, number>, onset: number, midi: number): number
  {
    const key = `${onset}:${midi}`;
    const order = seen.get(key) ?? 0;
    seen.set(key, order + 1);

    return order;
  }
}
