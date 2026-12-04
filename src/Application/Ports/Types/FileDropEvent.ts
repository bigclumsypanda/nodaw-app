import type { FileDropPosition } from "../Interfaces/FileDropPosition";

export type FileDropEvent = { readonly type: "over"; readonly position: FileDropPosition } | {
  readonly type: "drop";
  readonly paths: readonly string[];
  readonly position: FileDropPosition;
} | { readonly type: "leave" };
