export interface PluginStateRegistrar
{
  readonly register: (states: readonly { readonly sha256: string; readonly base64: string }[], replace: boolean) => Promise<void>;
}
