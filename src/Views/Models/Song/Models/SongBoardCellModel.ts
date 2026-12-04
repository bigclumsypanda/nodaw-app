import type { NoteEvent, PerformedAudioClip } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { ClipLines } from "@/Domain/Music/Score/Models/ClipLines";
import type { ClipLine, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { TAKE_CLIP } from "@/Domain/Music/Takes/Config/TakeClipConfig";

import { SONG_BOARD_MAX_NOTES_PER_CELL, SONG_BOARD_NOTE_GRID } from "../Config/SongBoardZoomConfig";
import type { SongAudioClip } from "../Types/SongAudioClip";
import type { SongBoardCell } from "../Types/SongBoardCell";
import type { SongBoardColumn } from "../Types/SongBoardColumn";
import type { SongBoardNote } from "../Types/SongBoardNote";
import type { SongBoardNoteRange } from "../Types/SongBoardNoteRange";
import type { SongBoardTimelineEntry } from "../Types/SongBoardTimelineEntry";
import type { SongClipKind } from "../Types/SongClipKind";

export class SongBoardCellModel
{
  static build(
    score: Score,
    column: SongBoardColumn,
    timeline: SongBoardTimelineEntry | undefined,
    track: string,
    range: SongBoardNoteRange | null,
    events: ReadonlyMap<string, readonly NoteEvent[]>,
    audio: readonly PerformedAudioClip[] = [],
  ): SongBoardCell
  {
    const clip = SongBoardCellModel.winningClip(score.clips, track, column);
    const kind = SongBoardCellModel.clipKind(clip);
    const notes = timeline === undefined || clip === null ? [] : SongBoardCellModel.notesFor(events, column, timeline, range);

    return {
      kind,
      override: clip !== null && clip.occurrence !== null,
      frozen: kind === "frozen",
      notes,
      audio: clip?.kind === "audio" ? SongBoardCellModel.audio(score, clip, column, audio) : null,
      piece: null,
      selection: {
        track,
        section: column.section,
        occurrence: clip === null ? SongBoardCellModel.emptyOccurrence(score.clips, track, column) : clip.occurrence,
        variant: clip?.variant ?? column.variant,
      },
    };
  }

  private static emptyOccurrence(clips: readonly ClipLine[], track: string, column: SongBoardColumn): number | null
  {
    return clips.some((clip) => clip.track === track && clip.section === column.section) ? column.occurrence : null;
  }

  private static audio(score: Score, clip: ClipLine, column: SongBoardColumn, placed: readonly PerformedAudioClip[]): SongAudioClip | null
  {
    const take = score.tracks.find((track) => track.name === clip.track)?.take ?? null;
    const file = score.takes.find((candidate) => candidate.name === take?.take)?.file;
    const whole = (name: string, fallback: number): number => (typeof clip.params[name] === "number" ? Number(clip.params[name]) : fallback);
    const here = placed.find((candidate) => candidate.section === column.section && candidate.occurrence === column.occurrence) ?? null;

    const asIs = clip.params["from"] === undefined;
    const bars = whole("bars", asIs ? 0 : 1);
    const songBars = asIs && bars === 0 ? null : bars;

    if (take === null || file === undefined) {
      return null;
    }

    const fade = whole("fade", TAKE_CLIP.fadeMs);

    return {
      file,
      take,
      from: whole("from", 1),
      bars,
      offset: asIs ? whole("offset", 0) : null,
      songBars,
      at: whole("at", 1),
      beat: whole("beat", 1),
      beats: here?.meterNum ?? score.header.meterNum,
      gain: whole("gain", 0),
      fadeIn: whole("fadein", fade),
      fadeOut: whole("fadeout", fade),
      muted: clip.params["mute"] === "on",
      sectionBars: column.bars,
      placed: here,
    };
  }

  private static winningClip(clips: readonly ClipLine[], track: string, column: SongBoardColumn): ClipLine | null
  {
    const override = ClipLines.last(clips, (clip) => clip.track === track && clip.section === column.section && clip.occurrence === column.occurrence);

    if (override !== undefined) {
      return override;
    }

    if (column.variant !== null) {
      const variant = ClipLines.last(clips, (clip) => clip.track === track && clip.section === column.section && clip.occurrence === null && clip.variant === column.variant);

      if (variant !== undefined) {
        return variant;
      }
    }

    return ClipLines.last(clips, (clip) => clip.track === track && clip.section === column.section && clip.occurrence === null && clip.variant === null) ?? null;
  }

  private static clipKind(clip: ClipLine | null): SongClipKind
  {
    if (clip === null) {
      return "empty";
    }

    if (clip.kind === "audio") {
      return "audio";
    }

    if (clip.kind === "notes" || clip.kind === "abc") {
      return clip.params["performed"] === true ? "frozen" : "explicit";
    }

    return "generated";
  }

  private static notesFor(events: ReadonlyMap<string, readonly NoteEvent[]>, column: SongBoardColumn, timeline: SongBoardTimelineEntry, range: SongBoardNoteRange | null): readonly SongBoardNote[]
  {
    const span = timeline.endTick - timeline.startTick;

    if (span <= 0) {
      return [];
    }

    const key = `${column.section}#${column.occurrence}${column.variant === null ? "" : `/${column.variant}`}`;
    const notes = new Map<string, SongBoardNote>();

    for (const event of events.get(key) ?? []) {
      if (event.onsetTick < timeline.startTick || event.onsetTick >= timeline.endTick) {
        continue;
      }

      const start = (event.onsetTick - timeline.startTick) / span;
      const length = Math.max(event.durationTicks / span, 0);
      const pitch = range === null || range.max === range.min ? 0.5 : Math.min(Math.max((event.midi - range.min) / (range.max - range.min), 0), 1);
      const cell = `${Math.round(start * SONG_BOARD_NOTE_GRID.slots)}:${Math.round(pitch * SONG_BOARD_NOTE_GRID.rows)}`;
      const note = { start, length: Math.min(length, 1 - start), pitch };
      const drawn = notes.get(cell);

      if (drawn === undefined || drawn.length < note.length) {
        notes.set(cell, note);
      }
    }

    return SongBoardCellModel.thin([...notes.values()].sort((left, right) => left.start - right.start));
  }

  private static thin(notes: readonly SongBoardNote[]): readonly SongBoardNote[]
  {
    if (notes.length <= SONG_BOARD_MAX_NOTES_PER_CELL) {
      return notes;
    }

    const stride = notes.length / SONG_BOARD_MAX_NOTES_PER_CELL;

    return Array.from({ length: SONG_BOARD_MAX_NOTES_PER_CELL }, (_, index) => notes[Math.floor(index * stride)]).filter((note) => note !== undefined);
  }
}
