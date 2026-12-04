export interface LivePluginSnapshot
{
  readonly stateSha256: string | null;
  readonly params: readonly { readonly id: number; readonly value: number }[];
}
