import type { ClipLine, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { AudioClipParams } from "../Types/AudioClipParams";
import type { SongAudioPiece } from "../Types/SongAudioPiece";
import type { SongBoardColumn } from "../Types/SongBoardColumn";
import { AudioClipOccurrence } from "./AudioClipOccurrence";

export class AudioClipCut
{
  static bar(piece: SongAudioPiece, into: number): number | null
  {
    const cut = Math.round(piece.before + into - piece.start);
    const offset = cut - piece.before;

    return cut <= 0 || offset < 0 || offset >= piece.bars ? null : cut;
  }

  static commands(score: Score, piece: SongAudioPiece, cut: number, semitones: number | null): ScoreCommand[] | null
  {
    const clip = AudioClipOccurrence.clip(score, piece.selection);
    const offset = cut - piece.before;
    const barSeconds = piece.seconds === null || piece.bars <= 0 ? null : (piece.seconds.end - piece.seconds.start) / piece.bars;

    if (clip === null || offset < 0 || offset >= piece.bars || cut <= 0) {
      return null;
    }

    if (!piece.continued) {
      const trimmed = AudioClipCut.rest(clip.params, piece, cut, barSeconds === null ? null : cut * barSeconds);

      return trimmed === null ? null : [{ kind: "setClip", address: piece.selection, patch: { params: { ...trimmed, at: piece.audio.at + cut } } }];
    }

    const beats = AudioClipCut.beats(score, piece.cell);
    const steps = Math.round(offset * beats);
    const start = { at: Math.floor(steps / beats) + 1, beat: (steps % beats) + 1 };
    const seconds = piece.seconds === null || barSeconds === null ? null : piece.seconds.start + (steps / beats) * barSeconds;
    const rest = AudioClipCut.rest(clip.params, piece, cut, seconds);

    if (rest === null) {
      return null;
    }

    const kept = AudioClipCut.fadeIn(clip.params);
    const pitched = AudioClipCut.pitch(clip.params, piece, semitones);

    return [
      { kind: "setClip", address: AudioClipOccurrence.own(score, piece.selection, piece.column), patch: { params: { bars: cut, ...kept.params }, removeParams: kept.remove } },
      {
        kind: "setClip",
        address: AudioClipOccurrence.address(score, piece.selection.track, piece.cell),
        patch: { kind: "audio", params: { ...AudioClipCut.fadeOut(rest), ...pitched, at: start.at, ...(start.beat === 1 ? {} : { beat: start.beat }) } },
      },
    ];
  }

  private static rest(params: ClipLine["params"], piece: SongAudioPiece, cut: number, seconds: number | null): AudioClipParams | null
  {
    const { audio } = piece;
    const kept = Object.fromEntries(Object.entries(params).filter(([name]) => name !== "at" && name !== "beat" && name !== "bars"));

    if (audio.offset === null) {
      return { ...kept, from: audio.from + cut, bars: audio.bars - cut };
    }

    if (seconds === null) {
      return null;
    }

    return { ...kept, offset: Math.round((audio.offset + seconds) * 100) / 100, ...(audio.songBars === null ? {} : { bars: audio.songBars - cut }) };
  }

  private static fadeIn(params: ClipLine["params"]): { readonly params: AudioClipParams; readonly remove: string[] }
  {
    const both = params["fade"];
    const own: AudioClipParams = params["fadein"] === undefined && both !== undefined ? { fadein: both } : {};

    return { params: own, remove: ["fade", "fadeout"].filter((name) => params[name] !== undefined) };
  }

  private static fadeOut(params: AudioClipParams): AudioClipParams
  {
    const both = params["fade"];
    const out: AudioClipParams = params["fadeout"] === undefined && both !== undefined ? { fadeout: both } : {};
    const rest = Object.fromEntries(Object.entries(params).filter(([name]) => name !== "fade" && name !== "fadein"));

    return { ...rest, ...out };
  }

  private static pitch(params: ClipLine["params"], piece: SongAudioPiece, semitones: number | null): AudioClipParams
  {
    return params["semitones"] === undefined && semitones !== null && piece.column.keyOverride !== piece.cell.keyOverride ? { semitones } : {};
  }

  private static beats(score: Score, column: SongBoardColumn): number
  {
    const own = Number(column.meterOverride?.split("/")[0]);

    return Number.isInteger(own) && own > 0 ? own : score.header.meterNum;
  }
}
