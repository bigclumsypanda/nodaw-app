export interface PluginSlotRequest
{
  readonly key: string;
  readonly target: string;
  readonly sound: string | null;
  readonly preset: string | null;
  readonly params: Readonly<Record<string, unknown>>;
}
