import type { NoteEvent, PerformedMarker, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { SongBoardColumn } from "../Types/SongBoardColumn";
import type { SongBoardData } from "../Types/SongBoardData";
import type { SongBoardGroup } from "../Types/SongBoardGroup";
import type { SongBoardNoteRange } from "../Types/SongBoardNoteRange";
import type { SongBoardPlayed } from "../Types/SongBoardPlayed";
import type { SongBoardRow } from "../Types/SongBoardRow";
import type { SongBoardTimelineEntry } from "../Types/SongBoardTimelineEntry";
import { SongBoardAudioCarry } from "./SongBoardAudioCarry";
import { SongBoardCellModel } from "./SongBoardCellModel";
import { SongBoardGear } from "./SongBoardGear";
import { SongBoardTakes } from "./SongBoardTakes";

export class SongBoardModel
{
  static build(score: Score, performed: PerformedScore | null): SongBoardData
  {
    const timeline = SongBoardModel.timeline(score, performed);
    const columns = timeline.map((entry, index) => SongBoardModel.column(score, entry.marker, index));
    const ranges = SongBoardModel.noteRanges(performed);
    const notesByTrack = SongBoardModel.notesByTrack(performed);
    const groups = SongBoardModel.groups(score, columns, timeline, ranges, { notes: notesByTrack, audio: performed?.audio ?? [] });

    return { columns, groups };
  }

  static timeline(score: Score, performed: PerformedScore | null): readonly SongBoardTimelineEntry[]
  {
    if (performed !== null && performed.markers.length > 0) {
      return performed.markers.map((marker, index) => {
        const next = performed.markers[index + 1] ?? null;

        return { marker, startTick: marker.startTick, endTick: next?.startTick ?? performed.durationTicks };
      });
    }

    return score.form.map((entry) => ({
      marker: { section: entry.section, variant: entry.variant, occurrence: entry.occurrence, startTick: 0, bars: entry.bars },
      startTick: 0,
      endTick: 0,
    }));
  }

  static column(score: Score, marker: PerformedMarker, index: number): SongBoardColumn
  {
    const section = score.sections.find((candidate) => candidate.name === marker.section);
    const keyOverride = section?.keyTonic === null || section?.keyTonic === undefined ? null : `${section.keyTonic}:${section.keyMode ?? "ionian"}`;
    const meterOverride = section?.meterNum === null || section?.meterNum === undefined ? null : `${section.meterNum}/${section.meterDen ?? 4}`;

    return {
      index,
      section: marker.section,
      occurrence: marker.occurrence,
      variant: marker.variant,
      label: `${marker.section}#${marker.occurrence}${marker.variant === null ? "" : `/${marker.variant}`}`,
      bars: marker.bars,
      variants: SongBoardModel.variantsFor(score, marker.section),
      overriddenVariants: SongBoardModel.overriddenVariants(score, marker.section),
      keyOverride,
      tempoOverride: section?.tempo ?? null,
      meterOverride,
    };
  }

  private static overriddenVariants(score: Score, section: string): readonly (string | null)[]
  {
    const variants: (string | null)[] = [];

    for (const clip of score.clips) {
      if (clip.section === section && clip.occurrence !== null && !variants.includes(clip.variant)) {
        variants.push(clip.variant);
      }
    }

    return variants;
  }

  private static variantsFor(score: Score, section: string): readonly (string | null)[]
  {
    const variants = new Set<string>();

    for (const entry of score.form) {
      if (entry.section === section && entry.variant !== null) {
        variants.add(entry.variant);
      }
    }

    for (const line of score.chords) {
      if (line.section === section && line.variant !== null) {
        variants.add(line.variant);
      }
    }

    for (const clip of score.clips) {
      if (clip.section === section && clip.variant !== null) {
        variants.add(clip.variant);
      }
    }

    return [null, ...[...variants].sort()];
  }

  private static groups(
    score: Score,
    columns: readonly SongBoardColumn[],
    timeline: readonly SongBoardTimelineEntry[],
    ranges: ReadonlyMap<string, SongBoardNoteRange>,
    played: SongBoardPlayed,
  ): readonly SongBoardGroup[]
  {
    const grouped = new Map<string, SongBoardRow[]>();
    const placed = new Set<string>();

    for (const track of score.tracks) {
      const rows = SongBoardModel.roleRows(grouped, track.role);

      rows.push(SongBoardModel.row(score, track.name, track.role, track.sound, false, null, null, columns, timeline, ranges, played));

      for (const layer of score.layers) {
        if (layer.parent !== track.name) {
          continue;
        }

        placed.add(layer.name);
        rows.push(SongBoardModel.row(score, layer.name, track.role, layer.sound ?? track.sound, true, track.name, layer.level, columns, timeline, ranges, played));
      }
    }

    for (const layer of score.layers) {
      if (placed.has(layer.name)) {
        continue;
      }

      SongBoardModel.roleRows(grouped, layer.parent).push(SongBoardModel.row(score, layer.name, layer.parent, layer.sound ?? "", true, layer.parent, layer.level, columns, timeline, ranges, played));
    }

    return [...grouped].map(([role, rows]) => ({ role, rows }));
  }

  private static roleRows(grouped: Map<string, SongBoardRow[]>, role: string): SongBoardRow[]
  {
    const rows = grouped.get(role) ?? [];

    grouped.set(role, rows);

    return rows;
  }

  private static row(
    score: Score,
    id: string,
    role: string,
    sound: string,
    layer: boolean,
    parent: string | null,
    level: number | null,
    columns: readonly SongBoardColumn[],
    timeline: readonly SongBoardTimelineEntry[],
    ranges: ReadonlyMap<string, SongBoardNoteRange>,
    played: SongBoardPlayed,
  ): SongBoardRow
  {
    const range = ranges.get(id) ?? null;

    const cells = SongBoardAudioCarry.apply(
      columns.map((column, index) => SongBoardCellModel.build(score, column, timeline[index], id, range, played.notes.get(id) ?? new Map(), played.audio.filter((clip) => clip.track === id))),
      columns,
    );

    return {
      id,
      name: id,
      role,
      sound,
      take: layer ? null : SongBoardTakes.of(score, id),
      layer,
      parent,
      level,
      mixLevel: SongBoardModel.mixParam(score, id, "level"),
      mixPan: SongBoardModel.mixParam(score, id, "pan"),
      gear: SongBoardGear.of(score, layer ? parent : id),
      effects: score.effects.find((chain) => chain.target === id)?.slots ?? [],
      macroCount: score.macros.filter((macro) => macro.track === id).length,
      cells,
    };
  }

  private static mixParam(score: Score, track: string, param: "level" | "pan"): number
  {
    const value = score.mix.find((entry) => entry.track === track)?.params[param];

    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  }

  private static noteRanges(performed: PerformedScore | null): ReadonlyMap<string, SongBoardNoteRange>
  {
    const ranges = new Map<string, SongBoardNoteRange>();

    if (performed === null) {
      return ranges;
    }

    for (const event of performed.events) {
      if (event.kind !== "note") {
        continue;
      }

      const current = ranges.get(event.source.track);

      if (current === undefined) {
        ranges.set(event.source.track, { min: event.midi, max: event.midi });
        continue;
      }

      ranges.set(event.source.track, { min: Math.min(current.min, event.midi), max: Math.max(current.max, event.midi) });
    }

    return ranges;
  }

  private static notesByTrack(performed: PerformedScore | null): ReadonlyMap<string, ReadonlyMap<string, readonly NoteEvent[]>>
  {
    const byTrack = new Map<string, Map<string, NoteEvent[]>>();

    if (performed === null) {
      return byTrack;
    }

    for (const event of performed.events) {
      if (event.kind !== "note") {
        continue;
      }

      const source = event.source;
      const key = `${source.section}#${source.occurrence}${source.variant === null ? "" : `/${source.variant}`}`;
      const byCell = byTrack.get(source.track) ?? new Map<string, NoteEvent[]>();

      if (!byTrack.has(source.track)) {
        byTrack.set(source.track, byCell);
      }

      const list = byCell.get(key) ?? [];

      if (!byCell.has(key)) {
        byCell.set(key, list);
      }

      list.push(event);
    }

    return byTrack;
  }
}
