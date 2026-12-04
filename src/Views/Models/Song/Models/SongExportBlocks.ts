import type { SongExportBlock } from "../Types/SongExportBlock";

export class SongExportBlocks
{
  static loop(engine: boolean, looping: boolean): SongExportBlock | null
  {
    if (!engine) {
      return "engine";
    }

    return looping ? null : "loop";
  }

  static song(engine: boolean, hasNotes: boolean): SongExportBlock | null
  {
    if (!engine) {
      return "engine";
    }

    return hasNotes ? null : "notes";
  }
}
