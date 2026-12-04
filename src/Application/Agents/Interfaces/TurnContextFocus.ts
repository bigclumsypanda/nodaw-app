export interface TurnContextFocus
{
  readonly track?: string | null;
  readonly section?: string | null;
  readonly occurrence?: number | null;
  readonly variant?: string | null;
  readonly sections?: readonly string[];
}
