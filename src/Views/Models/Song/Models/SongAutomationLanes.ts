import { AutomationRanges } from "@/Domain/Music/Score/Models/AutomationRanges";
import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import type { AutomationDef, AutomationPointDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { SONG_AUTOMATION_NEUTRAL } from "../Config/SongAutomationConfig";
import type { SongAutomationDot } from "../Interfaces/SongAutomationDot";
import type { SongAutomationLane } from "../Interfaces/SongAutomationLane";
import type { SongBoardColumn } from "../Types/SongBoardColumn";
import type { SongPluginParamLookup } from "../Types/SongPluginParamLookup";
import { SongAutomationTargetLabel } from "./SongAutomationTargetLabel";

export class SongAutomationLanes
{
  static lanes(score: Score, track: string, columns: readonly SongBoardColumn[], plugin: SongPluginParamLookup = () => null): SongAutomationLane[]
  {
    const lines = score.automation.filter((line) => line.track === track);
    const targets = [...new Set(lines.map((line) => line.target))];

    return targets.map((target) => ({
      target,
      cells: columns.map((column) => {
        const line = lines.find((candidate) => candidate.target === target && candidate.section === column.section && column.variant === null && candidate.occurrence === column.occurrence)
          ?? lines.find((candidate) => candidate.target === target && candidate.section === column.section && candidate.occurrence === null)
          ?? null;

        const range = SongAutomationLanes.range(score, { track, target }, plugin);

        return { line, dots: line === null ? [] : SongAutomationLanes.dots(line, column.bars, SongAutomationLanes.beatsPerBar(score, column.section), range) };
      }),
    }));
  }

  static mixOwners(score: Score): string[]
  {
    return [...new Set(score.automation.map((line) => line.track).filter((owner) => SongAutomationTargetLabel.owner(owner) !== null))];
  }

  static addLane(score: Score, track: string, target: string, column: SongBoardColumn, plugin: SongPluginParamLookup = () => null): readonly ScoreCommand[]
  {
    const address = FxParamTarget.is(target) ? FxParamTarget.resolve(target, score.effects.find((chain) => chain.target === track)) : null;
    const played = address !== null && typeof address !== "string" ? FxParamTarget.value(address) : (SONG_AUTOMATION_NEUTRAL[target] ?? 0);
    const value = Number.isNaN(played) ? (plugin(track, target)?.value ?? 0) : played;

    return [{ kind: "setAutomation", lane: { track, target, section: column.section, occurrence: null, points: [{ bar: 1, beat: 1, value }, { bar: null, beat: 1, value }], shape: null } }];
  }

  static isPluginParam(target: string): boolean
  {
    return FxParamTarget.is(target) && target.includes(".param:");
  }

  static startingAt(plugin: SongPluginParamLookup, start: number | null): SongPluginParamLookup
  {
    return (track, target) => {
      const known = plugin(track, target);

      return known === null || start === null ? known : { ...known, value: start };
    };
  }

  static removeLane(track: string, target: string): readonly ScoreCommand[]
  {
    return [{ kind: "removeAutomation", track, target, section: null, occurrence: null }];
  }

  static movePoint(
    score: Score,
    line: AutomationDef,
    index: number,
    at: { readonly x: number; readonly y: number; readonly bars: number },
    plugin: SongPluginParamLookup = () => null,
  ): readonly ScoreCommand[]
  {
    const beats = SongAutomationLanes.beatsPerBar(score, line.section);

    const moved = {
      ...SongAutomationLanes.position(at.x, at.bars, beats, line.points[index]?.bar === null),
      value: SongAutomationLanes.value(line.target, at.y, SongAutomationLanes.range(score, line, plugin)),
    };

    const points = line.points.map((point, at) => (at === index ? moved : point));

    return SongAutomationLanes.write(line, SongAutomationLanes.ordered(points));
  }

  static addPoint(score: Score, line: AutomationDef, at: { readonly x: number; readonly y: number; readonly bars: number }, plugin: SongPluginParamLookup = () => null): readonly ScoreCommand[]
  {
    const beats = SongAutomationLanes.beatsPerBar(score, line.section);
    const point = { ...SongAutomationLanes.position(at.x, at.bars, beats, false), value: SongAutomationLanes.value(line.target, at.y, SongAutomationLanes.range(score, line, plugin)) };

    return SongAutomationLanes.write(line, SongAutomationLanes.ordered([...line.points, point]));
  }

  static removePoint(line: AutomationDef, index: number): readonly ScoreCommand[]
  {
    const points = line.points.filter((_, at) => at !== index);

    if (points.length === 0) {
      return [{ kind: "removeAutomation", track: line.track, target: line.target, section: line.section, occurrence: line.occurrence }];
    }

    return SongAutomationLanes.write(line, points);
  }

  static label(target: string, value: number): string
  {
    if (target === "level") {
      return `${value > 0 ? "+" : ""}${value.toFixed(1)} dB`;
    }

    return value.toFixed(2);
  }

  private static range(score: Score, lane: Pick<AutomationDef, "track" | "target">, plugin: SongPluginParamLookup): readonly [number, number]
  {
    const range = AutomationRanges.of(score, lane.track, lane.target);

    if (Number.isFinite(range[0]) && Number.isFinite(range[1])) {
      return range;
    }

    const values = score.automation.filter((line) => line.track === lane.track && line.target === lane.target).flatMap((line) => line.points.map((point) => point.value));

    return plugin(lane.track, lane.target)?.range ?? [Math.min(0, ...values), Math.max(1, ...values)];
  }

  private static dots(line: AutomationDef, bars: number, beats: number, range: readonly [number, number]): SongAutomationDot[]
  {
    return line.points.map((point, index) => ({
      index,
      x: point.bar === null ? 1 : Math.min(1, ((point.bar - 1) + (point.beat - 1) / beats) / bars),
      y: (point.value - range[0]) / (range[1] - range[0]),
    }));
  }

  private static position(x: number, bars: number, beats: number, atEnd: boolean): Pick<AutomationPointDef, "bar" | "beat">
  {
    const steps = Math.round(Math.max(0, Math.min(1, x)) * bars * beats);

    if (atEnd || steps >= bars * beats) {
      return { bar: null, beat: 1 };
    }

    return { bar: Math.floor(steps / beats) + 1, beat: (steps % beats) + 1 };
  }

  private static value(target: string, y: number, range: readonly [number, number]): number
  {
    const raw = range[0] + Math.max(0, Math.min(1, y)) * (range[1] - range[0]);
    const step = target === "level" ? 0.5 : 0.01;

    return Math.round(raw / step) * step;
  }

  private static ordered(points: readonly AutomationPointDef[]): AutomationPointDef[]
  {
    const key = (point: AutomationPointDef): number => (point.bar === null ? Number.POSITIVE_INFINITY : point.bar * 1000 + point.beat);

    return [...points].sort((a, b) => key(a) - key(b));
  }

  private static write(line: AutomationDef, points: readonly AutomationPointDef[]): readonly ScoreCommand[]
  {
    const { line: _line, ...lane } = line;

    return [{ kind: "setAutomation", lane: { ...lane, points } }];
  }

  private static beatsPerBar(score: Score, section: string): number
  {
    return score.sections.find((candidate) => candidate.name === section)?.meterNum ?? score.header.meterNum;
  }
}
