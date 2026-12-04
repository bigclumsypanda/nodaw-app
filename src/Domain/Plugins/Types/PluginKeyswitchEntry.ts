export interface PluginKeyswitchEntry
{
  readonly title: string;
  readonly shortTitle: string;
  readonly key: number;
  readonly kind: "noteOn" | "onTheFly" | "onRelease" | "keyRange";
}
