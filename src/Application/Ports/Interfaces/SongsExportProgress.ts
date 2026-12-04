export interface SongsExportProgress
{
  readonly index: number;
  readonly total: number;
  readonly phase: "render" | "match" | "write" | "done";
}
