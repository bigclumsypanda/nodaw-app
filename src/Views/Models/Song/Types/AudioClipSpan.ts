import type { SongAudioPiece } from "./SongAudioPiece";

export type AudioClipSpan = ReadonlyArray<{ readonly index: number; readonly piece: SongAudioPiece }>;
