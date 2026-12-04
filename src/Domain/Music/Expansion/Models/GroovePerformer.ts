import { FEEL_OFF, GROOVE_GRID_TOLERANCE, HUMANIZE_SCALES, ROLE_FEEL_DEFAULTS, SIXTEENTH_TICKS, SWING_FEELS } from "../Config/GrooveTemplatesData";
import type { ClipExpandInput } from "../Types/ClipExpansion";
import type { GrooveLane } from "../Types/GrooveLane";
import type { GrooveMeter } from "../Types/GrooveMeter";
import type { GroovePlacement } from "../Types/GroovePlacement";
import type { GrooveLaneShape } from "../Types/GrooveTemplate";
import { DeterministicRandom } from "./DeterministicRandom";
import { ExpandHelpers } from "./ExpandHelpers";
import { GrooveLibrary } from "./GrooveLibrary";
import { MetricAccent } from "./MetricAccent";

export class GroovePerformer
{
  private static readonly ROLE_LANES: Readonly<Record<string, GrooveLane>> = { bass: "bass", keys: "comp", arp: "comp", lead: "lead" };

  static timing(placement: GroovePlacement): number
  {
    if (placement.frozen) {
      return 0;
    }

    const step = GroovePerformer.stepOf(placement.offsetInBar, placement.meter);
    const shape = MetricAccent.fitsTemplates(placement.meter) ? GroovePerformer.shapeFor(placement) : null;
    const groove = shape === null || step === null ? 0 : (shape.offsets[step] ?? 0) * SIXTEENTH_TICKS * GroovePerformer.amount(placement);

    return Math.round(groove + GroovePerformer.humanizeTiming(placement));
  }

  static velocity(placement: GroovePlacement): number
  {
    const step = GroovePerformer.stepOf(placement.offsetInBar, placement.meter);
    const shape = GroovePerformer.shapeFor(placement);
    const weight = shape === null || step === null ? 1 : GroovePerformer.accentWeight(shape, step, placement.meter);
    const accent = 1 + (weight - 1) * GroovePerformer.amount(placement);
    const humanize = ExpandHelpers.numParam(placement.params, "humanize", 0);
    const random = humanize > 0 ? GroovePerformer.gaussian(`${placement.noteKey}:v`) * humanize * HUMANIZE_SCALES.velocitySigma : 0;

    return Math.max(1, Math.min(127, Math.round(placement.velocity * accent + random)));
  }

  static placement(input: ClipExpandInput, note: { bar: number; offsetInBar: number; strikeKey: string; noteKey: string; velocity: number; lane: GrooveLane | null }): GroovePlacement
  {
    return {
      params: input.clip.params,
      songFeel: input.songFeel,
      role: input.role,
      lane: note.lane,
      offsetInBar: note.offsetInBar,
      meter: { num: input.meterNum, barTicks: input.barTicks },
      barKey: `${input.namespace}:${input.occurrence}:${note.bar}`,
      strikeKey: note.strikeKey,
      noteKey: note.noteKey,
      velocity: note.velocity,
      frozen: false,
    };
  }

  static swing(input: ClipExpandInput): number
  {
    const written = ExpandHelpers.numParam(input.clip.params, "swing", input.swing);
    const feel = GroovePerformer.feelName({ params: input.clip.params, songFeel: input.songFeel, role: input.role });
    const feelSwing = feel === null ? undefined : SWING_FEELS[feel];

    if (feelSwing === undefined) {
      return written;
    }

    if (MetricAccent.fitsTemplates({ num: input.meterNum, barTicks: input.barTicks })) {
      return 0;
    }

    return feelSwing * GroovePerformer.amount({ params: input.clip.params, songFeel: input.songFeel, role: input.role });
  }

  static laneForRole(role: string): GrooveLane | null
  {
    return GroovePerformer.ROLE_LANES[role] ?? null;
  }

  static feelName(placement: Pick<GroovePlacement, "params" | "songFeel" | "role">): string | null
  {
    const clip = placement.params["feel"];

    if (typeof clip === "string") {
      return clip === FEEL_OFF ? null : clip;
    }

    if (placement.songFeel.name !== null) {
      return placement.songFeel.name === FEEL_OFF ? null : placement.songFeel.name;
    }

    return ROLE_FEEL_DEFAULTS[placement.role]?.feel ?? null;
  }

  private static amount(placement: Pick<GroovePlacement, "params" | "songFeel" | "role">): number
  {
    const clip = placement.params["feel.amount"];

    if (typeof clip === "number") {
      return Math.max(0, Math.min(1, clip));
    }

    if (typeof placement.params["feel"] === "string") {
      return 1;
    }

    if (placement.songFeel.name !== null) {
      return Math.max(0, Math.min(1, placement.songFeel.amount ?? 1));
    }

    return ROLE_FEEL_DEFAULTS[placement.role]?.amount ?? 0;
  }

  private static shapeFor(placement: GroovePlacement): GrooveLaneShape | null
  {
    const name = GroovePerformer.feelName(placement);
    const template = name === null ? null : GrooveLibrary.template(name);

    if (template === null || placement.lane === null) {
      return null;
    }

    return GrooveLibrary.shape(template, placement.lane);
  }

  private static accentWeight(shape: GrooveLaneShape, step: number, meter: GrooveMeter): number
  {
    if (MetricAccent.fitsTemplates(meter)) {
      return shape.velocity[step] ?? 1;
    }

    return MetricAccent.of(step, meter);
  }

  private static stepOf(offsetInBar: number, meter: GrooveMeter): number | null
  {
    const sixteenths = offsetInBar / SIXTEENTH_TICKS;
    const step = Math.round(sixteenths);

    if (Math.abs(sixteenths - step) > GROOVE_GRID_TOLERANCE) {
      return null;
    }

    return step % Math.max(1, Math.round(meter.barTicks / SIXTEENTH_TICKS));
  }

  private static humanizeTiming(placement: GroovePlacement): number
  {
    const humanize = ExpandHelpers.numParam(placement.params, "humanize", 0);

    if (humanize <= 0) {
      return 0;
    }

    const drift = (DeterministicRandom.valueForKey(`${placement.barKey}:drift`) - 0.5) * 2 * HUMANIZE_SCALES.barDriftTicks;
    const note = GroovePerformer.gaussian(`${placement.strikeKey}:t`) * HUMANIZE_SCALES.noteSigmaTicks;
    const spread = (DeterministicRandom.valueForKey(`${placement.noteKey}:s`) - 0.5) * 2 * HUMANIZE_SCALES.chordSpreadTicks;

    return humanize * (drift + note + spread);
  }

  private static gaussian(key: string): number
  {
    const sum = DeterministicRandom.valueForKey(`${key}:0`) + DeterministicRandom.valueForKey(`${key}:1`) + DeterministicRandom.valueForKey(`${key}:2`);

    return (sum - 1.5) * 2;
  }
}
