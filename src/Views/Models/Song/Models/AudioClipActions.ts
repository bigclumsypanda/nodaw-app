import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import type { ClipLine, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { SongAudioToolsView } from "../Interfaces/SongAudioToolsView";
import type { AudioClipBoard } from "../Types/AudioClipBoard";
import type { AudioClipSpan } from "../Types/AudioClipSpan";
import type { ClipSelection } from "../Types/ClipSelection";
import type { SongAudioClip } from "../Types/SongAudioClip";
import type { SongAudioPiece } from "../Types/SongAudioPiece";
import type { SongBoardCell } from "../Types/SongBoardCell";
import { AudioClipCut } from "./AudioClipCut";
import { AudioClipOccurrence } from "./AudioClipOccurrence";

export class AudioClipActions
{
  static split(
    score: Score,
    board: AudioClipBoard,
    selection: ClipSelection,
    parts: readonly PlaybackFormPart[],
    frame: number,
    pitch: (audio: SongAudioClip) => number | null = () => null,
  ): ScoreCommand[] | null
  {
    const index = parts.findIndex((part) => frame >= part.startFrame && frame < part.endFrame);
    const part = parts[index];
    const column = board.columns[index];
    const piece = board.cells[index]?.piece;

    if (part === undefined || column === undefined || piece?.continued !== true || !AudioClipActions.same(piece.selection, selection)) {
      return null;
    }

    const cut = AudioClipCut.bar(piece, ((frame - part.startFrame) / Math.max(1, part.endFrame - part.startFrame)) * column.bars);

    return cut === null ? null : AudioClipCut.commands(score, piece, cut, pitch(piece.audio));
  }

  static duplicate(score: Score, board: AudioClipBoard, selection: ClipSelection, column: number | null): ScoreCommand[] | null
  {
    const clip = AudioClipOccurrence.clip(score, selection);
    const spans = AudioClipActions.spans(board.cells, selection);
    const span = spans.find((candidate) => candidate[0]?.index === column) ?? spans[0] ?? [];
    const end = span[span.length - 1];
    const next = end === undefined ? undefined : board.cells[end.index + 1];
    const after = end === undefined ? undefined : board.columns[end.index + 1];

    if (clip === null || next === undefined || after === undefined || next.audio !== null) {
      return null;
    }

    const params = Object.fromEntries(Object.entries(clip.params).filter(([name]) => name !== "at" && name !== "beat"));

    return [{ kind: "setClip", address: AudioClipOccurrence.address(score, selection.track, after), patch: { kind: "audio", params } }];
  }

  static mute(score: Score, selection: ClipSelection): ScoreCommand[] | null
  {
    const clip = AudioClipOccurrence.clip(score, selection);

    if (clip === null) {
      return null;
    }

    return [{ kind: "setClip", address: selection, patch: clip.params["mute"] === "on" ? { removeParams: ["mute"] } : { params: { mute: "on" } } }];
  }

  static state(score: Score, board: AudioClipBoard, selection: ClipSelection, clip: ClipLine, column: number | null): Omit<NonNullable<SongAudioToolsView["clip"]>, "splitReady">
  {
    return {
      muted: clip.params["mute"] === "on",
      canSplit: AudioClipActions.spansSections(board.cells, selection),
      canDuplicate: AudioClipActions.duplicate(score, board, selection, column) !== null,
    };
  }

  static spansSections(cells: readonly SongBoardCell[], selection: ClipSelection): boolean
  {
    return AudioClipActions.spans(cells, selection).some((span) => span.length > 1);
  }

  private static spans(cells: readonly SongBoardCell[], selection: ClipSelection): AudioClipSpan[]
  {
    const spans: Array<Array<{ readonly index: number; readonly piece: SongAudioPiece }>> = [];

    cells.forEach((cell, index) => {
      const piece = cell.piece;

      if (piece === null || !AudioClipActions.same(piece.selection, selection)) {
        return;
      }

      if (!piece.continued) {
        spans.push([]);
      }

      spans[spans.length - 1]?.push({ index, piece });
    });

    return spans;
  }

  private static same(left: ClipSelection, right: ClipSelection): boolean
  {
    return left.track === right.track && left.section === right.section && left.occurrence === right.occurrence && left.variant === right.variant;
  }
}
