export interface PluginKeyswitch
{
  readonly title: string;
  readonly shortTitle: string;
  readonly key: number;
  readonly kind: "noteOn" | "onTheFly" | "onRelease" | "keyRange";
  readonly min: number;
  readonly max: number;
}
