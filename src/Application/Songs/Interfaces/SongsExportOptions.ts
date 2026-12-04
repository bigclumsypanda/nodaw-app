export interface SongsExportOptions
{
  readonly songIds: readonly string[];
  readonly format: "mp3" | "wav" | "flac";
  readonly loudness: "match" | "own";
  readonly folder?: string;
  readonly overwrite?: boolean;
  readonly fileNamePattern?: string;
}
