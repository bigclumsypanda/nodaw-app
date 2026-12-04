export interface PluginStart
{
  readonly node: string;
  readonly plugin: string;
  readonly name: string | null;
  readonly stage: "waiting" | "launching" | "restoring" | "ready";
  readonly since: number;
}
