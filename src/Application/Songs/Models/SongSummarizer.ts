import type { Score, SectionDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";

import type { SongSummary } from "../Interfaces/SongSummary";
import { ScoreParseMemo } from "./ScoreParseMemo";

export class SongSummarizer
{
  static summarize(song: ProjectSong): SongSummary
  {
    const score = ScoreParseMemo.parse(song.score);
    const header = score.header;

    return {
      id: song.id,
      name: song.name,
      tempo: header.tempo,
      key: `${header.keyTonic} ${header.keyMode}`,
      meter: `${header.meterNum}/${header.meterDen}`,
      durationSeconds: SongSummarizer.duration(score),
      bars: score.form.reduce((sum, entry) => sum + entry.bars, 0),
      form: score.form.map((entry) => ({ section: entry.section, bars: entry.bars })),
      sectionCount: new Set(score.form.map((entry) => entry.section)).size,
      trackCount: score.tracks.length,
      layerCount: score.layers.length,
      clipCount: score.clips.length,
      macroCount: score.macros.length,
      variantCount: SongSummarizer.variants(score),
      roles: SongSummarizer.roles(score),
      tracks: score.tracks.map((track) => ({ name: track.name, role: track.role, sound: track.sound })),
      profile: score.master["profile"] ?? null,
      target: score.master["target"] ?? null,
      createdAt: song.createdAt,
      updatedAt: song.updatedAt,
    };
  }

  private static duration(score: Score): number
  {
    const sections = new Map<string, SectionDef>(score.sections.map((section) => [section.name, section]));
    let seconds = 0;

    for (const entry of score.form) {
      const section = sections.get(entry.section);
      const tempo = section?.tempo ?? score.header.tempo;
      const meterNum = section?.meterNum ?? score.header.meterNum;
      const meterDen = section?.meterDen ?? score.header.meterDen;
      const quartersPerBar = meterNum * (4 / meterDen);

      seconds += (entry.bars * quartersPerBar * 60) / Math.max(tempo, 1);
    }

    return seconds;
  }

  private static variants(score: Score): number
  {
    const named = [...score.form, ...score.clips].flatMap((entry) => (entry.variant === null ? [] : [`${entry.section}/${entry.variant}`]));

    return new Set(named).size;
  }

  private static roles(score: Score): readonly { readonly role: string; readonly count: number }[]
  {
    const counts = new Map<string, number>();

    for (const track of score.tracks) {
      counts.set(track.role, (counts.get(track.role) ?? 0) + 1);
    }

    return [...counts].map(([role, count]) => ({ role, count }));
  }
}
