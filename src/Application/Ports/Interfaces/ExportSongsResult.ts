export interface ExportedSongFile
{
  readonly number: number;
  readonly path: string;
  readonly loudSectionsLufs: number | null;
  readonly integratedLufs: number | null;
  readonly truePeakDb: number | null;
  readonly matchDb: number;
}

export interface ExportSongsResult
{
  readonly folder: string;
  readonly files: readonly ExportedSongFile[];
  readonly referenceLufs: number | null;
  readonly warnings: readonly string[];
}
