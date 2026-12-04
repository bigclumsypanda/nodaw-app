export interface OpeningProgress
{
  readonly total: number;
  readonly ready: number;
  readonly starting: readonly { readonly name: string; readonly stage: "waiting" | "launching" | "restoring"; readonly seconds: number }[];
  readonly seconds: number;
}
