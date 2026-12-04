export interface SongsExportRequest
{
  readonly key: number;
  readonly songIds: readonly string[] | null;
}
