import type { AutomationLane } from "@/Application/Audio/Types/AutomationLane";
import type { AutomationPoint } from "@/Application/Audio/Types/AutomationPoint";
import type { AutomationShape } from "@/Application/Audio/Types/AutomationShape";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { AutomationDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { EXP_CURVATURE } from "../Config/SoundShapingConfig";
import type { AutomationLaneSources } from "../Interfaces/AutomationLaneSources";
import type { PlacedLaneTarget } from "../Interfaces/PlacedLaneTarget";
import { MacroLaneTargets } from "./MacroLaneTargets";
import { MixLaneTargets } from "./MixLaneTargets";
import { TrackLaneTargets } from "./TrackLaneTargets";

export class AutomationLaneBuilder
{
  static build(score: Score, performed: PerformedScore, framesAt: (tick: number) => number, plan: RenderPlan, sources: AutomationLaneSources = {}): AutomationLane[]
  {
    const grouped = new Map<string, AutomationPoint[]>();
    const targets = new Map<string, PlacedLaneTarget>();

    for (const marker of performed.markers) {
      const lines = score.automation.filter((lane) => lane.section === marker.section);
      const own = marker.variant === null ? lines.filter((lane) => lane.occurrence === marker.occurrence) : [];
      const applied = [...own, ...lines.filter((lane) => lane.occurrence === null && !own.some((other) => other.track === lane.track && other.target === lane.target))];

      for (const lane of applied) {
        const resolved = AutomationLaneBuilder.place(score, lane, plan, sources);

        if (resolved === null) {
          continue;
        }

        const key = `${resolved.scope ?? "track"}\u0000${resolved.owner}\u0000${JSON.stringify(resolved.target)}`;
        const points = grouped.get(key) ?? [];
        const segment = AutomationLaneBuilder.segment(score, performed, framesAt, marker, lane, resolved);
        const previous = points.at(-1);
        const first = segment[0];

        if (previous !== undefined && first !== undefined && first.frame > previous.frame) {
          points.push({ frame: first.frame, value: previous.value, shape: previous.shape });
        }

        points.push(...segment);
        grouped.set(key, points);
        targets.set(key, resolved);
      }
    }

    return [...grouped].map(([key, points]) => {
      const placed = targets.get(key)!;

      return {
        track: placed.owner,
        ...(placed.scope === null ? {} : { scope: placed.scope }),
        target: placed.target,
        points: [...points].sort((a, b) => a.frame - b.frame),
      };
    });
  }

  private static place(score: Score, lane: AutomationDef, plan: RenderPlan, sources: AutomationLaneSources): PlacedLaneTarget | null
  {
    const track = plan.tracks.find((candidate) => candidate.id === lane.track);

    if (track !== undefined) {
      const fxSlots = sources.fxSlots?.get(lane.track);

      return TrackLaneTargets.resolve(score, lane.target, track, fxSlots)
        ?? MacroLaneTargets.resolve(score, lane.target, track, { fxSlots, soundMacros: sources.soundMacros?.get(lane.track) ?? null });
    }

    const chain = sources.mixChains?.find((candidate) => candidate.owner === lane.track);

    return chain === undefined ? null : MixLaneTargets.resolve(score, lane.target, chain, plan);
  }

  // The engine's exponential curve needs positive values: only frequency lanes use it; other `shape=exp` lanes are linear steps.
  private static segment(
    score: Score,
    performed: PerformedScore,
    framesAt: (tick: number) => number,
    marker: PerformedScore["markers"][number],
    lane: AutomationDef,
    resolved: PlacedLaneTarget,
  ): AutomationPoint[]
  {
    const startFrame = framesAt(marker.startTick);
    const barTicks = AutomationLaneBuilder.barTicks(score, marker.section, performed.ticksPerQuarter);
    const beatTicks = barTicks / AutomationLaneBuilder.beatsPerBar(score, marker.section);
    const endFrame = framesAt(marker.startTick + marker.bars * barTicks);
    const shape: AutomationShape = resolved.exp ? "exp" : "linear";

    const points = lane.points.map((point): AutomationPoint => {
      const frame = point.bar === null ? endFrame : framesAt(marker.startTick + (point.bar - 1) * barTicks + (point.beat - 1) * beatTicks);

      return { frame: Math.round(Math.max(startFrame, Math.min(endFrame, frame))), value: resolved.value(point.value), shape };
    });

    return lane.shape === "exp" && !resolved.exp ? AutomationLaneBuilder.accelerated(points) : points;
  }

  private static accelerated(points: readonly AutomationPoint[]): AutomationPoint[]
  {
    const steps = 8;
    const curve = (t: number): number => (Math.exp(EXP_CURVATURE * t) - 1) / (Math.exp(EXP_CURVATURE) - 1);
    const result: AutomationPoint[] = [];

    points.forEach((point, index) => {
      result.push(point);

      const next = points[index + 1];

      if (next === undefined || next.frame <= point.frame) {
        return;
      }

      for (let step = 1; step < steps; step += 1) {
        const t = step / steps;

        result.push({ frame: Math.round(point.frame + (next.frame - point.frame) * t), value: point.value + (next.value - point.value) * curve(t), shape: "linear" });
      }
    });

    return result;
  }

  private static beatsPerBar(score: Score, section: string): number
  {
    return score.sections.find((candidate) => candidate.name === section)?.meterNum ?? score.header.meterNum;
  }

  private static barTicks(score: Score, section: string, ticksPerQuarter: number): number
  {
    const override = score.sections.find((candidate) => candidate.name === section);
    const meterNum = override?.meterNum ?? score.header.meterNum;
    const meterDen = override?.meterDen ?? score.header.meterDen;

    return Math.round(meterNum * (4 / meterDen) * ticksPerQuarter);
  }
}
