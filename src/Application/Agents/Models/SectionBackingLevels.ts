import type { BackingSection } from "../Types/BackingSection";

export class SectionBackingLevels
{
  static relative(sections: readonly BackingSection[]): { readonly db: number; readonly onsets: number }[]
  {
    const sorted = sections.map((section) => section.lufs).sort((left, right) => left - right);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;

    return sections.map((section) => ({ db: Math.round(Math.max(-30, section.lufs - median) * 10) / 10, onsets: section.onsetsPerBar }));
  }
}
