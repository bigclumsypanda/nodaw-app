import type { ClipExpandInput, ClipExpandOutput } from "../../Expansion/Types/ClipExpansion";
import type { ControlPoint } from "../../Expansion/Types/ControlPoint";
import type { ControlEvent, NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { PhraseShape, PhrasingSettings } from "../../Expansion/Types/PhrasingSettings";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { DYNAMICS, MAX_PHRASING_CONTROLS_PER_CLIP, PEDAL_MODES, PHRASE_SHAPES, ROLE_PHRASING } from "../Config/PhrasingData";
import { ExpandHelpers } from "./ExpandHelpers";
import { HarmonicPedal } from "./HarmonicPedal";
import { PerformanceCurveWriter } from "./PerformanceCurveWriter";
import { PhraseShaper } from "./PhraseShaper";
import { PhraseSplitter } from "./PhraseSplitter";

export class PhrasingPass
{
  static apply(input: ClipExpandInput, output: ClipExpandOutput): ClipExpandOutput
  {
    if (input.clip.kind === "drums" || input.role === "drums" || output.notes.length === 0) {
      return output;
    }

    const diagnostics: ScoreDiagnostic[] = [];
    const settings = PhrasingPass.settings(input, output, diagnostics);
    const notes = output.notes.filter((note): note is NoteEvent => note.kind === "note");
    const phrases = PhraseSplitter.split(notes, input, settings.phraseBars);

    if (settings.shapesVelocity) {
      PhraseShaper.shape(notes, phrases, settings);
    }

    const clipEnd = input.startTick + input.bars * input.barTicks;

    const curves = [
      ...(settings.expression ? PerformanceCurveWriter.expression(notes, phrases, input, settings) : []),
      ...PerformanceCurveWriter.vibrato(notes, input, settings.vibrato),
    ].filter((point) => point.tick < clipEnd);

    // Resets at the clip's end are kept whole: the next clip must never inherit a held pedal, lowered level or vibrato.
    const reset: ControlPoint[] = [
      ...(settings.expression ? [{ tick: clipEnd, controller: 11, value: 127 }] : []),
      ...(curves.some((point) => point.controller === 1) ? [{ tick: clipEnd, controller: 1, value: 0 }] : []),
    ];

    const required = [...HarmonicPedal.points(notes, input, settings.pedal), ...reset];
    const kept = PhrasingPass.withinBudget(input, required, curves, diagnostics).sort((left, right) => left.tick - right.tick);
    const controls = PhrasingPass.events(input, kept, output.eventIdNext);

    ExpandHelpers.spendBudget(input.eventBudget, controls.length);

    return {
      ...output,
      notes,
      controls: [...output.controls, ...controls],
      diagnostics: [...output.diagnostics, ...diagnostics],
      eventIdNext: output.eventIdNext + controls.length,
    };
  }

  private static withinBudget(input: ClipExpandInput, required: ControlPoint[], curves: ControlPoint[], diagnostics: ScoreDiagnostic[]): ControlPoint[]
  {
    const room = Math.min(MAX_PHRASING_CONTROLS_PER_CLIP, input.eventBudget.remaining);

    if (required.length + curves.length <= room) {
      return [...required, ...curves];
    }

    const curvesOnly = `Phrasing curves need ${curves.length} controller events (room for ${room - required.length}); the clip plays without expression and vibrato curves.`;
    const nothing = `Phrasing needs ${required.length} pedal events (room for ${room}); the clip plays unphrased.`;

    diagnostics.push({
      line: input.clip.line,
      column: 1,
      code: "limit-exceeded",
      message: required.length <= room ? curvesOnly : nothing,
      hint: "Use `expression=off` or `vibrato=0`, or split the clip, on long dense parts.",
    });

    return required.length <= room ? required : [];
  }

  private static events(input: ClipExpandInput, points: readonly ControlPoint[], idStart: number): ControlEvent[]
  {
    const source = ExpandHelpers.makeSource(input.track, input.section, input.occurrence, input.variant, input.clip.line, 0);

    return points.map((point, index) => ({
      kind: "cc",
      id: `e${idStart + index}`,
      controller: point.controller,
      value: point.value,
      ...(point.exact === undefined ? {} : { exact: point.exact }),
      onsetTick: Math.max(input.startTick, point.tick),
      source,
    }));
  }

  private static settings(input: ClipExpandInput, output: ClipExpandOutput, diagnostics: ScoreDiagnostic[]): PhrasingSettings
  {
    const params = input.clip.params;
    const role = ROLE_PHRASING[input.role];
    const shape = PhrasingPass.choice(input, "shape", PHRASE_SHAPES, role?.shape ?? "flat", diagnostics) as PhraseShape;
    const dyn = ExpandHelpers.strParam(params, "dyn", "");
    const phrase = ExpandHelpers.numParam(params, "phrase", 0);
    const style = params["style"];
    const guitar = input.clip.kind === "chord" && (style === "strum" || style === "pick");
    const pedalled = !guitar && (input.clip.kind === "chord" || role?.pedal === true);
    const pedal = PhrasingPass.choice(input, "pedal", PEDAL_MODES, pedalled ? "auto" : "off", diagnostics) as PhrasingSettings["pedal"];

    if (dyn !== "" && !Object.hasOwn(DYNAMICS, dyn)) {
      PhrasingPass.unknown(input, "dyn", dyn, Object.keys(DYNAMICS), diagnostics);
    }

    return {
      shape,
      dynamics: Object.hasOwn(DYNAMICS, dyn) ? DYNAMICS[dyn as keyof typeof DYNAMICS] / ExpandHelpers.baseVelocity(params) : 1,
      phraseBars: phrase >= 1 ? Math.round(phrase) : null,
      expression: PhrasingPass.switchedOn(params["expression"], role?.expression === true),
      vibrato: Math.max(0, Math.min(1, ExpandHelpers.numParam(params, "vibrato", role?.vibrato ?? 0))),
      pedal,
      shapesVelocity: PhrasingPass.velocitiesOpen(input, output),
    };
  }

  private static velocitiesOpen(input: ClipExpandInput, output: ClipExpandOutput): boolean
  {
    if (input.clip.kind !== "notes" && input.clip.kind !== "abc") {
      return output.usesGenerator;
    }

    return input.clip.params["performed"] !== true;
  }

  private static switchedOn(value: string | number | boolean | undefined, fallback: boolean): boolean
  {
    if (value === undefined) {
      return fallback;
    }

    return value === true || value === "on" || value === "auto";
  }

  private static choice(input: ClipExpandInput, key: string, options: readonly string[], fallback: string, diagnostics: ScoreDiagnostic[]): string
  {
    const value = ExpandHelpers.strParam(input.clip.params, key, fallback);

    if (options.includes(value)) {
      return value;
    }

    PhrasingPass.unknown(input, key, value, options, diagnostics);

    return fallback;
  }

  private static unknown(input: ClipExpandInput, key: string, value: string, options: readonly string[], diagnostics: ScoreDiagnostic[]): void
  {
    diagnostics.push({ line: input.clip.line, column: 1, code: "syntax", message: `Unknown \`${key}=${value}\`; the clip plays its default.`, hint: `Use ${key}=${options.join("|")}.` });
  }
}
