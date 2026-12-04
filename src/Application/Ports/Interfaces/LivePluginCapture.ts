import type { PluginParamInfo } from "./PluginScanReport";

export interface LivePluginCapture
{
  readonly stateSha256: string | null;
  readonly stateBase64: string | null;
  readonly params: readonly { readonly id: number; readonly value: number }[];
  readonly infos: readonly PluginParamInfo[];
  readonly changed: readonly number[];
  readonly stateChanged: boolean;
}
