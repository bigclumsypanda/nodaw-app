import { DRUM_FILL_DEFAULTS, DRUM_FILL_SIZES, DRUM_FILL_STYLES, FILL_TOM_RUN } from "../Config/DrumPerformanceData";
import { SIXTEENTH_TICKS } from "../Config/GrooveTemplatesData";
import type { DrumFillPlan } from "../Types/DrumFillPlan";
import type { DrumHit } from "../Types/DrumHit";
import { DeterministicRandom } from "./DeterministicRandom";
import { ExpandHelpers } from "./ExpandHelpers";

export class DrumFillBuilder
{
  static plan(params: Readonly<Record<string, string | number | boolean>>, bars: number, barTicks: number, feel: string | null): DrumFillPlan | null
  {
    const fill = ExpandHelpers.strParam(params, "fill", "");
    const every = /^every:(\d+)$/u.exec(fill);
    const fillBars = new Set<number>();

    if (fill === "last") {
      fillBars.add(bars - 1);
    } else if (every !== null && Number(every[1]) > 0) {
      for (let bar = Number(every[1]) - 1; bar < bars; bar += Number(every[1])) {
        fillBars.add(bar);
      }
    }

    if (fillBars.size === 0) {
      return null;
    }

    const size = DRUM_FILL_SIZES[ExpandHelpers.strParam(params, "fill.size", DRUM_FILL_DEFAULTS.size)] ?? DRUM_FILL_SIZES[DRUM_FILL_DEFAULTS.size] ?? barTicks;
    const style = ExpandHelpers.strParam(params, "fill.style", "");

    return {
      bars: fillBars,
      size: Math.min(size, barTicks),
      intensity: Math.max(0, Math.min(1, ExpandHelpers.numParam(params, "fill.intensity", DRUM_FILL_DEFAULTS.intensity))),
      style: style === "toms" || style === "snare" || style === "sparse" ? style : DRUM_FILL_STYLES[feel ?? "straight"] ?? "toms",
      crash: ExpandHelpers.strParam(params, "fill.crash", "on") !== "off",
    };
  }

  static hits(plan: DrumFillPlan, input: { bar: number; barTicks: number; velocity: number; namespace: string }): { hits: DrumHit[]; crash: DrumHit | null }
  {
    const start = input.barTicks - plan.size;
    const grid = plan.style === "sparse" ? (SIXTEENTH_TICKS * 4) / 3 : SIXTEENTH_TICKS;
    const steps = Math.max(1, Math.round(plan.size / grid));
    const hits: DrumHit[] = [];

    for (let step = 0; step < steps; step += 1) {
      const progress = steps === 1 ? 1 : step / (steps - 1);
      const offsetInBar = Math.round(start + step * grid);
      const key = `${input.namespace}:fill:${input.bar}:${step}`;
      const density = plan.style === "sparse" ? 0.35 + 0.45 * plan.intensity : 0.45 + 0.5 * plan.intensity;
      const keep = step === steps - 1 || DeterministicRandom.valueForKey(key) < density * (0.6 + 0.4 * progress);

      if (keep) {
        hits.push({
          lane: DrumFillBuilder.laneAt(plan.style, progress, step),
          bar: input.bar,
          offsetInBar,
          velocity: Math.round(input.velocity * (0.65 + 0.15 * plan.intensity + 0.35 * progress)),
          key,
          ornament: plan.style === "snare" && step % 4 === 0 && progress > 0.5 ? "flam" : null,
        });
      }

      if (plan.style !== "sparse" && (offsetInBar % (SIXTEENTH_TICKS * 4)) === 0) {
        hits.push({ lane: "k", bar: input.bar, offsetInBar, velocity: input.velocity, key: `${key}:k`, ornament: null });
      }
    }

    if (plan.style === "sparse") {
      hits.push({ lane: "k", bar: input.bar, offsetInBar: Math.round(start + (steps - 1) * grid), velocity: input.velocity, key: `${input.namespace}:fill:${input.bar}:k`, ornament: null });
    }

    if (!plan.crash) {
      return { hits, crash: null };
    }

    return { hits, crash: { lane: "c", bar: input.bar + 1, offsetInBar: 0, velocity: Math.round(input.velocity * 1.15), key: `${input.namespace}:fill:${input.bar}:crash`, ornament: null } };
  }

  private static laneAt(style: DrumFillPlan["style"], progress: number, step: number): string
  {
    if (style === "snare") {
      return "s";
    }

    if (style === "sparse") {
      return ["s", "t2", "s", "t3"][step % 4] ?? "s";
    }

    return FILL_TOM_RUN[Math.min(FILL_TOM_RUN.length - 1, Math.floor(progress * FILL_TOM_RUN.length))] ?? "s";
  }
}
