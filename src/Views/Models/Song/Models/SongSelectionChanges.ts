import type { ChatFocusChip } from "@/Application/Chat/Interfaces/ChatFocusChip";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { ClipSelection } from "../Types/ClipSelection";
import type { SongPartRef, SongSelection } from "../Types/SongSelection";
import { SongLoopValue } from "./SongLoopValue";

export class SongSelectionChanges
{
  static toggleTrack(current: SongSelection, track: string): SongSelection
  {
    if (current.track !== track) {
      return { ...current, track };
    }

    return SongSelectionChanges.withoutTrack(current);
  }

  static toggleCell(current: SongSelection, cell: ClipSelection): SongSelection
  {
    if (current.cell !== null && SongSelectionChanges.sameCell(current.cell, cell)) {
      return { ...current, cell: null, track: null };
    }

    return { ...current, cell, track: cell.track };
  }

  static withoutPart(current: SongSelection): SongSelection
  {
    return { ...current, part: null, parts: [], previewVariant: null };
  }

  static withoutChip(current: SongSelection, chip: ChatFocusChip): SongSelection
  {
    if (chip.kind === "track") {
      return SongSelectionChanges.withoutTrack(current);
    }

    return SongSelectionChanges.keepParts(current, (part) => `part:${SongLoopValue.of(part)}` !== chip.id);
  }

  static withinScore(current: SongSelection, score: Score): SongSelection
  {
    const track = current.track;
    const trackGone = track !== null && !score.tracks.some((candidate) => candidate.name === track) && !score.layers.some((layer) => layer.name === track);
    const inForm = (part: SongPartRef): boolean => score.form.some((entry) => SongSelectionChanges.samePart(part, entry));
    let next = current;

    if (trackGone) {
      next = SongSelectionChanges.withoutTrack(next);
    }

    if (!current.parts.every(inForm)) {
      next = SongSelectionChanges.keepParts(next, inForm);
    }

    return next;
  }

  private static keepParts(current: SongSelection, keep: (part: SongPartRef) => boolean): SongSelection
  {
    const parts = current.parts.filter(keep);

    if (parts.length === 0) {
      return SongSelectionChanges.withoutPart(current);
    }

    const anchorKept = current.part !== null && parts.some((part) => SongSelectionChanges.samePart(current.part, part));

    return { ...current, part: anchorKept ? current.part : (parts[parts.length - 1] ?? null), parts };
  }

  static samePart(left: SongPartRef | null, right: SongPartRef): boolean
  {
    return left !== null && left.section === right.section && left.occurrence === right.occurrence && (left.variant ?? null) === (right.variant ?? null);
  }

  private static withoutTrack(current: SongSelection): SongSelection
  {
    return { ...current, track: null, cell: null };
  }

  private static sameCell(left: ClipSelection, right: ClipSelection): boolean
  {
    return left.track === right.track && left.section === right.section && left.occurrence === right.occurrence && left.variant === right.variant;
  }
}
