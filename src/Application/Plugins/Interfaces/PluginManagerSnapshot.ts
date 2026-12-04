import type { PluginManagerRow } from "./PluginManagerRow";

export interface PluginManagerSnapshot
{
  readonly rows: readonly PluginManagerRow[];
  readonly locations: readonly { readonly path: string; readonly exists: boolean }[];
  readonly folders: readonly string[];
  readonly noticeAccepted: boolean;
  readonly scan: { readonly done: number; readonly total: number } | null;
  readonly error: string | null;
  readonly ready: boolean;
}
