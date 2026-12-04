import { TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeMetadata } from "../Interfaces/TakeMetadata";
import type { TakeSection } from "../Interfaces/TakeSection";
import type { TakeLetter } from "../Types/TakeLetter";
import type { TakeSegment } from "../Types/TakeSegment";
import { TakeVectors } from "./TakeVectors";

export class TakeSectionLabeler
{
  static label(segments: readonly TakeSegment[], lyrics: readonly string[], metadata: TakeMetadata | null, placed: readonly string[] | null = null): TakeSection[]
  {
    const letters = TakeSectionLabeler.letters(segments, lyrics);
    const roles = placed ?? TakeSectionLabeler.tagged(segments, metadata) ?? TakeSectionLabeler.roles(segments, letters);
    const names = TakeSectionLabeler.names(segments, roles);

    return segments.map((segment, index) => ({
      name: names[index] ?? `part${index + 1}`,
      role: roles[index] ?? "inst",
      startBar: segment.start + 1,
      bars: segment.bars,
      confidence: TakeSectionLabeler.confidence(letters, segment, roles[index] ?? "inst"),
    }));
  }

  private static letters(segments: readonly TakeSegment[], lyrics: readonly string[]): Map<number, TakeLetter>
  {
    const energy = TakeVectors.zscores(segments.map((segment) => segment.loudness));
    const out = new Map<number, TakeLetter>();

    for (const [index, segment] of segments.entries()) {
      const known = out.get(segment.letter);
      const occurrences = [...(known?.occurrences ?? []), index];
      const texts = occurrences.map((occurrence) => lyrics[occurrence] ?? "").filter((text) => text.length > 0);
      const pairs = texts.slice(1).map((text) => TakeVectors.wordOverlap(texts[0] ?? "", text));

      out.set(segment.letter, {
        letter: segment.letter,
        occurrences,
        vocals: occurrences.reduce((sum, occurrence) => sum + (segments[occurrence]?.vocals ?? 0), 0) / occurrences.length,
        energy: occurrences.reduce((sum, occurrence) => sum + (energy[occurrence] ?? 0), 0) / occurrences.length,
        lyricRepeat: pairs.length === 0 ? 0 : pairs.reduce((sum, value) => sum + value, 0) / pairs.length,
      });
    }

    return out;
  }

  private static roles(segments: readonly TakeSegment[], letters: ReadonlyMap<number, TakeLetter>): string[]
  {
    const all = [...letters.values()];
    const sung = all.filter((letter) => letter.vocals >= TAKE_SKETCH.vocalBar);
    const pool = sung.length > 0 ? sung : all;
    const repeated = pool.filter((letter) => letter.occurrences.length >= 2);
    const chorusScore = (letter: TakeLetter): number => 0.5 * letter.occurrences.length + letter.energy + 2 * letter.lyricRepeat;
    const chorus = [...TakeSectionLabeler.chorusCandidates(repeated, pool)].sort((left, right) => chorusScore(right) - chorusScore(left))[0];
    const firstChorus = chorus?.occurrences[0] ?? segments.length;
    const byFirst = (left: TakeLetter, right: TakeLetter): number => (left.occurrences[0] ?? 0) - (right.occurrences[0] ?? 0);
    const others = pool.filter((letter) => letter !== chorus);
    const repeatedOthers = others.filter((letter) => letter.occurrences.length >= 2).sort(byFirst);
    const verse = repeatedOthers[0] ?? (sung.length > 0 ? others.filter((letter) => (letter.occurrences[0] ?? Infinity) < firstChorus).sort(byFirst)[0] : undefined);

    return segments.map((segment, index) => {
      const letter = letters.get(segment.letter);

      if (sung.length === 0) {
        return TakeSectionLabeler.instrumentalRole(segments, index, letter, { chorus, verse });
      }

      if ((letter?.vocals ?? 0) < TAKE_SKETCH.vocalBar) {
        return TakeSectionLabeler.unsungRole(segments, index, letter);
      }

      if (letter === chorus) {
        return "chorus";
      }

      if (letter === verse) {
        return "verse";
      }

      if (letter !== undefined && TakeSectionLabeler.leadsInto(segments, letter, chorus)) {
        return "prechorus";
      }

      return letter?.occurrences.length === 1 && index > firstChorus ? "bridge" : "verse";
    });
  }

  private static instrumentalRole(
    segments: readonly TakeSegment[],
    index: number,
    letter: TakeLetter | undefined,
    picks: { readonly chorus: TakeLetter | undefined; readonly verse: TakeLetter | undefined },
  ): string
  {
    const lone = (letter?.occurrences.length ?? 1) === 1;

    if (index === 0 && lone) {
      return "intro";
    }

    if (index === segments.length - 1 && lone) {
      return "outro";
    }

    if (letter === picks.chorus) {
      return "chorus";
    }

    if (letter === picks.verse) {
      return "verse";
    }

    return (letter?.energy ?? 0) < 0 ? "break" : "inst";
  }

  private static chorusCandidates(repeated: readonly TakeLetter[], pool: readonly TakeLetter[]): readonly TakeLetter[]
  {
    if (repeated.length > 0) {
      return repeated;
    }

    return pool.length > 1 ? pool : [];
  }

  private static unsungRole(segments: readonly TakeSegment[], index: number, letter: TakeLetter | undefined): string
  {
    if (segments.slice(0, index).every((segment) => segment.vocals < TAKE_SKETCH.vocalBar)) {
      return "intro";
    }

    if (segments.slice(index + 1).every((segment) => segment.vocals < TAKE_SKETCH.vocalBar)) {
      return "outro";
    }

    return (letter?.energy ?? 0) < 0 ? "break" : "inst";
  }

  private static leadsInto(segments: readonly TakeSegment[], letter: TakeLetter, chorus: TakeLetter | undefined): boolean
  {
    if (chorus === undefined) {
      return false;
    }

    return letter.occurrences.every((occurrence) => segments[occurrence + 1]?.letter === chorus.letter);
  }

  private static tagged(segments: readonly TakeSegment[], metadata: TakeMetadata | null): string[] | null
  {
    const tags = (metadata?.sections ?? []).map((section) => TakeSectionLabeler.tagRole(section.tag)).filter((role): role is string => role !== null);
    const sung = segments.filter((segment) => segment.vocals >= TAKE_SKETCH.vocalBar);

    if (tags.length === 0 || tags.filter((tag) => !["intro", "outro", "inst", "break"].includes(tag)).length !== sung.length) {
      return null;
    }

    let next = 0;
    const sungTags = tags.filter((tag) => !["intro", "outro", "inst", "break"].includes(tag));

    return segments.map((segment, index) => {
      if (segment.vocals < TAKE_SKETCH.vocalBar) {
        return TakeSectionLabeler.unsungRole(segments, index, undefined);
      }

      next += 1;

      return sungTags[next - 1] ?? "verse";
    });
  }

  static tagRole(tag: string): string | null
  {
    const word = tag.toLowerCase().replace(/[^a-z-]/g, "");

    if (word.startsWith("pre")) {
      return "prechorus";
    }

    const known = ["intro", "verse", "chorus", "bridge", "outro", "break", "inst"].find((role) => word.startsWith(role));

    return known ?? (word.includes("solo") || word.includes("instrumental") ? "inst" : null);
  }

  private static names(segments: readonly TakeSegment[], roles: readonly string[]): string[]
  {
    const byMaterial = new Map<string, string>();
    const counts = new Map<string, number>();

    return segments.map((segment, index) => {
      const role = roles[index] ?? "inst";
      const key = `${role}:${segment.letter}:${segment.bars}`;
      const known = byMaterial.get(key);

      if (known !== undefined) {
        return known;
      }

      const count = (counts.get(role) ?? 0) + 1;
      const name = count === 1 ? role : `${role}${count}`;

      counts.set(role, count);
      byMaterial.set(key, name);

      return name;
    });
  }

  private static confidence(letters: ReadonlyMap<number, TakeLetter>, segment: TakeSegment, role: string): number
  {
    const letter = letters.get(segment.letter);
    const repeats = Math.min(1, ((letter?.occurrences.length ?? 1) - 1) / 2);
    const lyric = letter?.lyricRepeat ?? 0;
    const base = role === "intro" || role === "outro" ? 0.7 : 0.4 + 0.3 * repeats + 0.3 * lyric;

    return Math.round(Math.min(1, base) * 100) / 100;
  }
}
