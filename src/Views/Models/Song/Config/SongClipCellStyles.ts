import type { SongClipKind } from "../Types/SongClipKind";

export const SONG_CLIP_CELL_STYLES: Readonly<Record<SongClipKind, string>> = {
  generated: "",
  frozen: "nodaw-frozen-clip",
  explicit: "border-l-[3px]",
  audio: "hidden",
  empty: "hidden",
};
