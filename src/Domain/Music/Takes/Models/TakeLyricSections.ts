import { TAKE_LYRIC_SECTIONS, TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeMetadata } from "../Interfaces/TakeMetadata";
import type { TakeLyricPlacement } from "../Types/TakeLyricPlacement";
import type { TakeSegment } from "../Types/TakeSegment";
import { TakeBarBeats } from "./TakeBarBeats";
import type { TakeBarGrid } from "./TakeBarGrid";
import { TakeLyricMatcher } from "./TakeLyricMatcher";
import { TakeSectionLabeler } from "./TakeSectionLabeler";

export class TakeLyricSections
{
  static place(input: {
    readonly analysis: TakeAnalysis;
    readonly grid: TakeBarGrid;
    readonly metadata: TakeMetadata | null;
    readonly segments: readonly TakeSegment[];
  }): { readonly segments: TakeSegment[]; readonly roles: string[]; readonly confidence: number } | null
  {
    const { analysis, grid, metadata } = input;
    const tags = (metadata?.sections ?? []).map((section, index) => ({ index, role: TakeSectionLabeler.tagRole(section.tag), lines: section.lines }));
    const sung = tags.filter((tag) => tag.role !== null && tag.lines.length > 0);
    const words = TakeLyricMatcher.words(analysis, grid);

    if (sung.length < 2 || words.length === 0 || grid.count === 0) {
      return null;
    }

    const boundaries = TakeLyricSections.boundaries(analysis, input.segments);
    const placed: TakeLyricPlacement[] = [];

    for (const found of TakeLyricMatcher.chain(sung.map((tag) => TakeLyricMatcher.candidates(words, TakeLyricMatcher.probe(tag.lines))))) {
      const tag = sung[found.tag];
      const previous = placed.at(-1);
      const start = TakeLyricSections.snap(grid, boundaries, found.time, previous?.start ?? -1);

      if (tag === undefined || start >= grid.count || (previous !== undefined && start <= previous.start)) {
        continue;
      }

      placed.push({ tag: tag.index, role: tag.role ?? "verse", start, key: `${tag.role}:${TakeLyricMatcher.probe(tag.lines).join(" ")}` });
    }

    if (placed.length < 2 || placed.length < TAKE_LYRIC_SECTIONS.minFound * sung.length) {
      return null;
    }

    const entries = TakeLyricSections.withUnsung(placed, tags, { analysis, grid, boundaries });

    return { ...TakeLyricSections.segmentsOf(entries, analysis, grid.count), confidence: Math.round((placed.length / sung.length) * 100) / 100 };
  }

  private static boundaries(analysis: TakeAnalysis, segments: readonly TakeSegment[]): number[]
  {
    const phrases = segments.flatMap((segment) => segment.phrases.map((_, index) => segment.start + segment.phrases.slice(0, index).reduce((sum, bars) => sum + bars, 0)));
    const turns = TakeBarBeats.odd(analysis).map((entry) => entry.bar);

    return [...new Set([...phrases, ...turns])].sort((left, right) => left - right);
  }

  private static snap(grid: TakeBarGrid, boundaries: readonly number[], time: number, after: number): number
  {
    const index = grid.barOf(time);
    const bar = grid.bars[index];

    if (bar === undefined) {
      return time < (grid.bars[0]?.start ?? 0) ? 0 : grid.count;
    }

    const position = index + (time - bar.start) / (bar.end - bar.start);
    const nearest = boundaries.filter((boundary) => boundary > after).reduce((best, boundary) => (Math.abs(boundary - position) < Math.abs(best - position) ? boundary : best), Infinity);

    if (Math.abs(nearest - position) <= TAKE_LYRIC_SECTIONS.snapBars) {
      return nearest;
    }

    return position - index > TAKE_LYRIC_SECTIONS.pickupShare ? index + 1 : index;
  }

  private static withUnsung(
    placed: readonly TakeLyricPlacement[],
    tags: readonly { readonly index: number; readonly role: string | null; readonly lines: readonly string[] }[],
    context: { readonly analysis: TakeAnalysis; readonly grid: TakeBarGrid; readonly boundaries: readonly number[] },
  ): { readonly role: string; readonly start: number; readonly key: string }[]
  {
    const entries: { role: string; start: number; key: string }[] = [];
    const first = placed[0];
    const missed = tags.find((tag) => tag.lines.length > 0 && tag.role !== null && tag.index < (first?.tag ?? -1));
    const voice = TakeLyricSections.voiceStart(context.analysis);
    const lost = missed === undefined || first === undefined || voice < 0 ? null : TakeLyricSections.snap(context.grid, context.boundaries, context.grid.bars[voice]?.start ?? 0, -1);

    if (first !== undefined && first.start > 0 && (lost === null || lost > 0)) {
      entries.push({ role: "intro", start: 0, key: "intro" });
    }

    if (lost !== null && first !== undefined && lost < first.start && missed !== undefined) {
      entries.push({ role: missed.role ?? "verse", start: lost, key: `${missed.role}:lost` });
    }

    for (const [position, section] of placed.entries()) {
      entries.push(section);

      const next = placed[position + 1];
      const until = next?.start ?? context.grid.count;
      const unsung = tags.filter((tag) => tag.index > section.tag && tag.index < (next?.tag ?? Infinity) && tag.lines.length === 0 && tag.role !== null && tag.role !== "intro");
      const gapRole = next === undefined ? "outro" : unsung[0]?.role;

      if (gapRole === undefined || gapRole === null) {
        continue;
      }

      const start = TakeLyricSections.afterSinging(context, section.start, until);

      if (start !== null) {
        entries.push({ role: gapRole === "outro" && next !== undefined ? "inst" : gapRole, start, key: gapRole });
      }
    }

    return entries;
  }

  private static voiceStart(analysis: TakeAnalysis): number
  {
    return TakeLyricSections.voiced(analysis).indexOf(true);
  }

  private static voiced(analysis: TakeAnalysis): boolean[]
  {
    const sung = analysis.bars.filter((bar) => bar.vocals >= TAKE_SKETCH.vocalBar).map((bar) => bar.vocalLoudness).sort((left, right) => left - right);
    const median = sung[Math.floor(sung.length / 2)] ?? 0;

    return analysis.bars.map((bar) => bar.vocals >= TAKE_SKETCH.vocalBar && bar.vocalLoudness >= median - TAKE_LYRIC_SECTIONS.bleedDb);
  }

  private static afterSinging(context: { readonly analysis: TakeAnalysis; readonly grid: TakeBarGrid; readonly boundaries: readonly number[] }, from: number, until: number): number | null
  {
    const voiced = TakeLyricSections.voiced(context.analysis);
    let last = until - 1;

    while (last > from && voiced[last] !== true) {
      last -= 1;
    }

    const gap = last + 1;

    if (until - gap < TAKE_LYRIC_SECTIONS.unsungBars) {
      return null;
    }

    const start = context.boundaries.find((boundary) => boundary >= gap && boundary < until) ?? gap;

    return start > from && start < until ? start : null;
  }

  private static segmentsOf(
    entries: readonly { readonly role: string; readonly start: number; readonly key: string }[],
    analysis: TakeAnalysis,
    count: number,
  ): { segments: TakeSegment[]; roles: string[] }
  {
    const letters = new Map<string, number>();

    const segments = entries.map((entry, index) => {
      const end = entries[index + 1]?.start ?? count;
      const bars = analysis.bars.slice(entry.start, end);
      const letter = letters.get(entry.key) ?? letters.size;
      const size = TAKE_SKETCH.phraseBars;

      letters.set(entry.key, letter);

      return {
        start: entry.start,
        bars: end - entry.start,
        letter,
        phrases: Array.from({ length: Math.ceil((end - entry.start) / size) }, (_, phrase) => Math.min(size, end - entry.start - phrase * size)),
        vocals: bars.reduce((sum, bar) => sum + bar.vocals, 0) / Math.max(1, bars.length),
        loudness: bars.reduce((sum, bar) => sum + bar.loudness, 0) / Math.max(1, bars.length),
      };
    });

    return { segments, roles: entries.map((entry) => entry.role) };
  }
}
