export type SongsExportStep = { readonly phase: "mix"; readonly index: number; readonly total: number; readonly song: string } | {
  readonly phase: "render" | "match" | "write" | "done";
  readonly index: number;
  readonly total: number;
  readonly song: string;
  readonly fraction?: number;
};
