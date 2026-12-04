export interface TrackMacroView
{
  readonly key: string;
  readonly name: string;
  readonly target: string;
  readonly range: string | null;
  readonly value01: number;
  readonly display: string;
  readonly format: (value01: number) => string;
  readonly active: boolean;
}
