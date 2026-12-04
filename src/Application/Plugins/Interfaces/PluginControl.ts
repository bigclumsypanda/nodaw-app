export interface PluginControl
{
  readonly id: number;
  readonly name: string;
  readonly group: string;
  readonly value: number;
  readonly text: string | null;
  readonly min: number;
  readonly max: number;
  readonly range: readonly [string, string] | null;
  readonly steps: number | null;
  readonly main: boolean;
}
