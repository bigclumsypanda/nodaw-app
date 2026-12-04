export interface PluginSearchMacros
{
  readonly macros: readonly { readonly name: string; readonly target: string }[];
  readonly numbered: number;
}
