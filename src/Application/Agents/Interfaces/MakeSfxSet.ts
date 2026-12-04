export interface MakeSfxSet
{
  readonly name: string | null;
  readonly recipe: string | null;
  readonly description: string | null;
  readonly generate: string | null;
  readonly seconds: number;
  readonly prefix: string;
  readonly count: number;
  readonly seed: number;
}
