import { DRUM_LANES } from "@/Domain/Music/Expansion/Config/DrumLanes";
import { MiniNotation } from "@/Domain/Music/Expansion/Models/MiniNotation";
import type { ClipLine, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { ScoreClipLocator } from "@/Domain/Transactions/Models/ScoreClipLocator";

import { CLIP_DRAWER_DRUM_LANES, CLIP_DRAWER_MAX_STEPS_PER_BAR, CLIP_DRAWER_MIN_STEPS_PER_BAR, CLIP_DRAWER_STEP_TICKS } from "../Config/ClipDrawerConfig";
import type { ClipDrumCell } from "../Types/ClipDrumCell";
import type { ClipDrumGrid } from "../Types/ClipDrumGrid";
import type { ClipSelection } from "../Types/ClipSelection";

export class ClipDrumGridModel
{
  private static readonly STEP_MODIFIERS = /[!?~^_=]+$/u;

  static build(parsed: Score, selection: ClipSelection, kitLanes: readonly string[] | null = null): ClipDrumGrid
  {
    const location = ScoreClipLocator.locate(parsed, selection);
    const rows = kitLanes === null ? CLIP_DRAWER_DRUM_LANES : Object.keys(DRUM_LANES).filter((lane) => kitLanes.includes(lane));

    if ("error" in location) {
      return { address: selection, supported: false, kind: null, pattern: null, lanes: rows, stepsPerBar: 16, bars: [], error: location.error };
    }

    const clip = ClipDrumGridModel.sourceOf(location);
    const stepsPerBar = ClipDrumGridModel.stepsPerBar(parsed, selection.section);
    const supported = clip?.kind === "drums";
    const segments = supported ? ClipDrumGridModel.splitBars(clip?.pattern ?? "") : [];

    return {
      address: selection,
      supported,
      kind: clip?.kind ?? null,
      pattern: clip?.pattern ?? null,
      lanes: supported ? ClipDrumGridModel.lanesOf(segments, rows) : rows,
      stepsPerBar,
      bars: segments.map((segment, index) => ({ index, cells: ClipDrumGridModel.cellsOf(segment, index, stepsPerBar) })),
      error: null,
    };
  }

  static toggle(input: { readonly pattern: string; readonly barIndex: number; readonly lane: string; readonly step: number; readonly stepsPerBar: number; readonly lanes: readonly string[] }): string
  {
    const segments = ClipDrumGridModel.splitBars(input.pattern);

    if (input.barIndex < 0 || input.barIndex >= segments.length) {
      return input.pattern;
    }

    const cells = ClipDrumGridModel.cellsOf(segments[input.barIndex] ?? "", input.barIndex, input.stepsPerBar);
    const key = ClipDrumGridModel.cellKey(input.lane, input.step);
    const next = ClipDrumGridModel.cycle(cells.get(key));
    const updated = new Map(cells);

    if (next === null) {
      updated.delete(key);
    } else {
      updated.set(key, next);
    }

    const tokens: string[] = [];

    for (let step = 0; step < input.stepsPerBar; step += 1) {
      let token = ".";

      for (const lane of input.lanes) {
        const cell = updated.get(ClipDrumGridModel.cellKey(lane, step));

        if (cell !== undefined) {
          token = `${lane}${cell.accent ? "!" : ""}${cell.chance ? "?" : ""}${ClipDrumGridModel.ornamentSuffix(cell.ornament)}`;

          break;
        }
      }

      tokens.push(token);
    }

    segments[input.barIndex] = tokens.join(" ");

    return segments.join(" | ");
  }

  static cellKey(lane: string, step: number): string
  {
    return `${lane}:${step}`;
  }

  private static sourceOf(location: ReturnType<typeof ScoreClipLocator.locate>): ClipLine | null
  {
    if ("error" in location) {
      return null;
    }

    switch (location.mode) {
      case "inPlace":
      case "replace":
        return location.clip;
      case "override":
        return location.base;
      case "variant":
        return location.template;
      case "create":
        return null;
    }
  }

  private static cycle(cell: ClipDrumCell | undefined): ClipDrumCell | null
  {
    if (cell === undefined) {
      return { accent: false, chance: false, ornament: null };
    }

    if (!cell.accent) {
      return { ...cell, accent: true };
    }

    return null;
  }

  private static cellsOf(segment: string, barIndex: number, stepsPerBar: number): Map<string, ClipDrumCell>
  {
    const parsed = MiniNotation.parse(segment, { barIndex });
    const bar = parsed.bars[0];
    const cells = new Map<string, ClipDrumCell>();

    if (bar === undefined) {
      return cells;
    }

    for (const step of bar.steps) {
      if (DRUM_LANES[step.token] === undefined) {
        continue;
      }

      const index = Math.min(stepsPerBar - 1, Math.max(0, Math.round(step.offset * stepsPerBar)));
      const key = ClipDrumGridModel.cellKey(step.token, index);
      const existing = cells.get(key);

      cells.set(key, { accent: step.accent || (existing?.accent ?? false), chance: step.chance || (existing?.chance ?? false), ornament: step.ornament ?? existing?.ornament ?? null });
    }

    return cells;
  }

  private static lanesOf(segments: readonly string[], rows: readonly string[]): readonly string[]
  {
    const present = new Set<string>();

    for (const segment of segments) {
      for (const token of segment.split(/\s+/u)) {
        const lane = token.replace(ClipDrumGridModel.STEP_MODIFIERS, "");

        if (DRUM_LANES[lane] !== undefined) {
          present.add(lane);
        }
      }
    }

    return [...rows, ...[...present].filter((lane) => !rows.includes(lane)).sort()];
  }

  private static ornamentSuffix(ornament: ClipDrumCell["ornament"]): string
  {
    if (ornament === "drag") {
      return "==";
    }

    return ornament === "flam" ? "=" : "";
  }

  private static splitBars(pattern: string): string[]
  {
    const parts: string[] = [];
    let depth = 0;
    let current = "";

    for (const character of pattern) {
      if (character === "[" || character === "<") {
        depth += 1;
      }

      if (character === "]" || character === ">") {
        depth = Math.max(0, depth - 1);
      }

      if (character === "|" && depth === 0) {
        parts.push(current.trim());
        current = "";

        continue;
      }

      current += character;
    }

    parts.push(current.trim());

    return parts;
  }

  private static stepsPerBar(parsed: Score, section: string): number
  {
    const definition = parsed.sections.find((candidate) => candidate.name === section);
    const meterNum = definition?.meterNum ?? parsed.header.meterNum;
    const meterDen = definition?.meterDen ?? parsed.header.meterDen;
    const barTicks = Math.round(meterNum * (4 / meterDen) * 960);

    return Math.min(CLIP_DRAWER_MAX_STEPS_PER_BAR, Math.max(CLIP_DRAWER_MIN_STEPS_PER_BAR, Math.round(barTicks / CLIP_DRAWER_STEP_TICKS)));
  }
}
