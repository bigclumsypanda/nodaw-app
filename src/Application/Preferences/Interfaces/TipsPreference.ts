export interface TipsPreference
{
  readonly enabled: boolean;
  readonly hidden: readonly string[];
  readonly followed: readonly string[];
  readonly shown: Readonly<Record<string, number>>;
  readonly turns: number;
}
