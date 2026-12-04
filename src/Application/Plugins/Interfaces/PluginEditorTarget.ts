export interface PluginEditorTarget
{
  readonly track: string;
  readonly target: "sound" | "chain" | `fx${number}`;
}
