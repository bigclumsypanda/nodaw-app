export type TakeClipSource = {
  readonly file: string | null;
  readonly sha256: string | null;
  readonly fileStart: number;
  readonly separation: "clean" | "fast";
  readonly clean: { readonly start: number; readonly end: number } | null;
  readonly missing: boolean;
};
