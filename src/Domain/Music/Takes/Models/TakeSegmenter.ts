import { TAKE_BOUNDARY, TAKE_MAX_SECTION_BARS, TAKE_PICKUP_COST, TAKE_SAME_SECTION, TAKE_SILENT_BAR_DB, TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeBarInput } from "../Types/TakeBarInput";
import type { TakeSegment } from "../Types/TakeSegment";
import type { TakeSpan } from "../Types/TakeSpan";
import { TakeVectors } from "./TakeVectors";

export class TakeSegmenter
{
  static segments(input: TakeBarInput): { readonly segments: TakeSegment[]; readonly confidence: number }
  {
    const count = input.vectors.length;

    if (count === 0) {
      return { segments: [], confidence: 0 };
    }

    const phrases = TakeSegmenter.phrases(input, count);
    const strengths = phrases.slice(1).map((phrase, index) => TakeSegmenter.boundary(input, phrases[index] ?? phrase, phrase));
    const groups = TakeSegmenter.split(input, TakeSegmenter.group(phrases, strengths));
    const letters = TakeSegmenter.letters(input, groups);
    const margins = strengths.map((strength) => Math.min(1, Math.abs(strength - TAKE_BOUNDARY.threshold) / TAKE_BOUNDARY.threshold));
    const confidence = margins.length === 0 ? 0.5 : margins.reduce((sum, value) => sum + value, 0) / margins.length;

    const segments = groups.map((group, index) => {
      const start = group[0]?.start ?? 0;
      const end = group.at(-1)?.end ?? start;

      return {
        start,
        bars: end - start,
        letter: letters[index] ?? index,
        phrases: group.map((phrase) => phrase.end - phrase.start),
        vocals: TakeSegmenter.average(input.vocals, start, end),
        loudness: TakeSegmenter.average(input.loudness, start, end),
      };
    });

    return { segments, confidence: Math.round(confidence * 100) / 100 };
  }

  private static phrases(input: TakeBarInput, count: number): TakeSpan[]
  {
    const size = TAKE_SKETCH.phraseBars;
    const music = TakeSegmenter.music(input.loudness);
    const raw = Array.from({ length: count }, (_, bar) => TakeSegmenter.novelty(input, bar, music));
    const novelty = raw.map((value, bar) => Math.max(0, value - ((raw[bar - 1] ?? value) + (raw[bar + 1] ?? value)) / 2));
    let phase = 0;
    let best = -Infinity;

    for (let candidate = 0; candidate < Math.min(size, count); candidate += 1) {
      const at: number[] = [];

      for (let bar = candidate; bar < count; bar += size) {
        if (bar - size >= music.start && bar + size <= music.end) {
          at.push(novelty[bar] ?? 0);
        }
      }

      const score = at.length === 0 ? 0 : at.reduce((sum, value) => sum + value, 0) / at.length;

      if (score > best + TAKE_PICKUP_COST * candidate) {
        best = score;
        phase = candidate;
      }
    }

    const starts = [0, ...Array.from({ length: Math.ceil((count - phase) / size) }, (_, index) => phase + index * size)].filter((start, index, all) => start < count && all.indexOf(start) === index);
    const spans = starts.map((start, index) => ({ start, end: starts[index + 1] ?? count }));
    const last = spans.at(-1);

    if (last !== undefined && spans.length > 1 && last.end - last.start < 2) {
      const previous = spans[spans.length - 2];

      spans.splice(spans.length - 2, 2, { start: previous?.start ?? last.start, end: last.end });
    }

    return spans;
  }

  private static novelty(input: TakeBarInput, bar: number, music: TakeSpan): number
  {
    const size = TAKE_SKETCH.phraseBars;

    if (bar - size < music.start || bar + size > music.end) {
      return 0;
    }

    return 1 - TakeSegmenter.phraseSimilarity(input, { start: bar - size, end: bar }, { start: bar, end: bar + size });
  }

  private static music(loudness: readonly number[]): TakeSpan
  {
    const sorted = [...loudness].sort((left, right) => left - right);
    const floor = (sorted[Math.floor(sorted.length / 2)] ?? 0) - TAKE_SILENT_BAR_DB;
    const start = loudness.findIndex((value) => value >= floor);
    let end = loudness.length;

    while (end > start + 1 && (loudness[end - 1] ?? floor) < floor) {
      end -= 1;
    }

    return { start: Math.max(0, start), end };
  }

  private static phraseSimilarity(input: TakeBarInput, left: TakeSpan, right: TakeSpan): number
  {
    const length = Math.min(left.end - left.start, right.end - right.start);

    if (length <= 0) {
      return 0;
    }

    let sum = 0;

    for (let offset = 0; offset < length; offset += 1) {
      const a = left.start + offset;
      const b = right.start + offset;
      const sameChord = input.symbols[a] === input.symbols[b] ? 1 : 0;

      sum += 0.5 * TakeVectors.cosine(input.vectors[a] ?? [], input.vectors[b] ?? []) + 0.5 * sameChord;
    }

    return sum / length;
  }

  private static boundary(input: TakeBarInput, before: TakeSpan, after: TakeSpan): number
  {
    const material = 1 - TakeSegmenter.phraseSimilarity(input, before, after);
    const vocals = Math.abs(TakeSegmenter.average(input.vocals, before.start, before.end) - TakeSegmenter.average(input.vocals, after.start, after.end));
    const energy = Math.min(1, Math.abs(TakeSegmenter.average(input.loudness, before.start, before.end) - TakeSegmenter.average(input.loudness, after.start, after.end)) / TAKE_BOUNDARY.energyRangeDb);

    return TAKE_BOUNDARY.material * material + TAKE_BOUNDARY.vocals * vocals + TAKE_BOUNDARY.energy * energy;
  }

  private static group(phrases: readonly TakeSpan[], strengths: readonly number[]): TakeSpan[][]
  {
    const groups: TakeSpan[][] = [];

    for (const [index, phrase] of phrases.entries()) {
      const strength = index === 0 ? Infinity : strengths[index - 1] ?? 0;
      const current = groups.at(-1);

      if (current === undefined || strength >= TAKE_BOUNDARY.threshold) {
        groups.push([phrase]);
        continue;
      }

      current.push(phrase);
    }

    return groups;
  }

  private static split(input: TakeBarInput, groups: readonly TakeSpan[][]): TakeSpan[][]
  {
    const out: TakeSpan[][] = [];

    for (const group of groups) {
      const pending = [group];

      while (pending.length > 0) {
        const current = pending.shift() ?? [];
        const bars = (current.at(-1)?.end ?? 0) - (current[0]?.start ?? 0);

        if (bars <= TAKE_MAX_SECTION_BARS || current.length < 2) {
          out.push(current);
          continue;
        }

        let cut = 1;
        let strongest = -Infinity;

        for (let index = 1; index < current.length; index += 1) {
          const strength = TakeSegmenter.boundary(input, current[index - 1] ?? current[0] ?? { start: 0, end: 0 }, current[index] ?? { start: 0, end: 0 });

          if (strength > strongest) {
            strongest = strength;
            cut = index;
          }
        }

        pending.unshift(current.slice(0, cut), current.slice(cut));
      }
    }

    return out;
  }

  private static letters(input: TakeBarInput, groups: readonly TakeSpan[][]): number[]
  {
    const letters: number[] = [];
    const representatives: { readonly letter: number; readonly group: readonly TakeSpan[] }[] = [];

    for (const group of groups) {
      const match = representatives
        .map((entry) => ({ entry, similarity: TakeSegmenter.sectionSimilarity(input, entry.group, group) }))
        .filter(({ similarity }) => similarity >= TAKE_SAME_SECTION.threshold)
        .sort((left, right) => right.similarity - left.similarity)[0];

      if (match !== undefined) {
        letters.push(match.entry.letter);
        continue;
      }

      representatives.push({ letter: representatives.length, group });
      letters.push(representatives.length - 1);
    }

    return letters;
  }

  private static sectionSimilarity(input: TakeBarInput, left: readonly TakeSpan[], right: readonly TakeSpan[]): number
  {
    const count = Math.min(left.length, right.length);
    let sum = 0;

    for (let index = 0; index < count; index += 1) {
      const a = left[index];
      const b = right[index];

      sum += a === undefined || b === undefined ? 0 : TakeSegmenter.phraseSimilarity(input, a, b);
    }

    return count === 0 ? 0 : sum / count - TAKE_SAME_SECTION.lengthPenalty * Math.abs(left.length - right.length);
  }

  private static average(values: readonly number[], start: number, end: number): number
  {
    const slice = values.slice(start, Math.max(start + 1, end));

    return slice.reduce((sum, value) => sum + value, 0) / Math.max(1, slice.length);
  }
}
