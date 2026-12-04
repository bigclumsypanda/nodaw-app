import type { PluginParamInfo, PluginParamPage } from "./PluginScanReport";

export interface CapturedPluginSound
{
  readonly stateSha256: string | null;
  readonly stateBase64: string | null;
  readonly params: readonly { readonly id: number; readonly value: number }[];
  readonly infos: readonly PluginParamInfo[];
  readonly pages?: readonly PluginParamPage[];
  readonly unread?: readonly number[];
}
