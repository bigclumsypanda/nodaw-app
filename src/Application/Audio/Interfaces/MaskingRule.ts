export interface MaskingRule
{
  readonly over: string;
  readonly under: readonly string[];
  readonly fromHz: number;
  readonly toHz: number;
}
