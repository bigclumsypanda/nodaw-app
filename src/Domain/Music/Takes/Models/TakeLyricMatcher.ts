import { TAKE_LYRIC_SECTIONS, TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeLyricWord } from "../Types/TakeLyricWord";
import type { TakeBarGrid } from "./TakeBarGrid";

export class TakeLyricMatcher
{
  static words(analysis: TakeAnalysis, grid: TakeBarGrid): TakeLyricWord[]
  {
    return TakeLyricMatcher.heard(analysis, grid).flatMap((segment) => {
      const tokens = TakeLyricMatcher.tokens(segment.text);

      return tokens.map((word, index) => ({ word, time: segment.start + ((segment.end - segment.start) * index) / Math.max(1, tokens.length) }));
    });
  }

  static heard(analysis: TakeAnalysis, grid: TakeBarGrid): TakeAnalysis["lyrics"]["segments"]
  {
    return analysis.lyrics.segments.filter((segment) => {
      const first = Math.max(0, grid.barOf(segment.start));
      const last = Math.max(first, grid.barOf(segment.end - 1e-3));
      const bars = analysis.bars.slice(first, last + 1);

      return bars.reduce((sum, bar) => sum + bar.vocals, 0) / Math.max(1, bars.length) >= TAKE_SKETCH.vocalBar;
    });
  }

  private static tokens(text: string): string[]
  {
    return text.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter((word) => word.length > 0);
  }

  static probe(lines: readonly string[]): string[]
  {
    return TakeLyricMatcher.tokens(lines.slice(0, 2).join(" ")).slice(0, TAKE_LYRIC_SECTIONS.probeWords);
  }

  static candidates(words: readonly TakeLyricWord[], probe: readonly string[]): { readonly index: number; readonly time: number }[]
  {
    const anchors = probe.slice(0, Math.ceil(probe.length / 2));
    const found: { index: number; time: number }[] = [];

    const heard = (index: number): { readonly anchor: number; readonly common: number } | null => {
      const anchor = anchors.indexOf(words[index]?.word ?? "");

      if (anchor < 0) {
        return null;
      }

      const window = words.slice(index, index + probe.length - anchor + TAKE_LYRIC_SECTIONS.slackWords).map((word) => word.word);

      return { anchor, common: TakeLyricMatcher.common(probe.slice(anchor), window) };
    };

    const passes = (index: number): boolean => {
      const hit = heard(index);

      return hit !== null && hit.common >= Math.max(TAKE_LYRIC_SECTIONS.minWords, TAKE_LYRIC_SECTIONS.match * (probe.length - hit.anchor));
    };

    const score = (index: number): number => {
      const hit = heard(index);

      return hit === null || !passes(index) ? -Infinity : hit.common - hit.anchor / 2;
    };

    for (let index = 0; index < words.length && probe.length > 0; index += 1) {
      if (!passes(index)) {
        continue;
      }

      const near = Array.from({ length: 2 * TAKE_LYRIC_SECTIONS.slackWords + 1 }, (_, offset) => index + offset).filter((candidate) => candidate < words.length);
      const best = near.reduce((top, candidate) => (score(candidate) > score(top) ? candidate : top), index);
      const anchor = Math.max(0, anchors.indexOf(words[best]?.word ?? ""));
      const time = words[best]?.time ?? 0;
      const pace = ((words[best + 1]?.time ?? time) - time) || TAKE_LYRIC_SECTIONS.wordSeconds;

      found.push({ index: best, time: time - anchor * pace });
      index = best + Math.max(0, probe.length - anchor - 1);
    }

    return found;
  }

  static chain(options: readonly (readonly { readonly index: number; readonly time: number }[])[]): { readonly tag: number; readonly time: number }[]
  {
    const items = options.flatMap((found, tag) => found.map((place) => ({ tag, ...place })));
    const best = items.map(() => ({ length: 1, previous: -1 }));

    for (const [current, item] of items.entries()) {
      for (const [before, earlier] of items.slice(0, current).entries()) {
        const length = (best[before]?.length ?? 0) + 1;

        if (earlier.tag < item.tag && earlier.index < item.index && length > (best[current]?.length ?? 0)) {
          best[current] = { length, previous: before };
        }
      }
    }

    let last = best.reduce((top, entry, index) => (entry.length > (best[top]?.length ?? 0) ? index : top), 0);
    const out: { tag: number; time: number }[] = [];

    while (last >= 0 && items[last] !== undefined) {
      const item = items[last];

      if (item !== undefined) {
        out.unshift({ tag: item.tag, time: item.time });
      }

      last = best[last]?.previous ?? -1;
    }

    return out;
  }

  private static common(left: readonly string[], right: readonly string[]): number
  {
    let row = new Array<number>(right.length + 1).fill(0);

    for (const word of left) {
      const next = [0];

      for (let column = 1; column <= right.length; column += 1) {
        next.push(word === right[column - 1] ? (row[column - 1] ?? 0) + 1 : Math.max(row[column] ?? 0, next[column - 1] ?? 0));
      }

      row = next;
    }

    return row[right.length] ?? 0;
  }
}
