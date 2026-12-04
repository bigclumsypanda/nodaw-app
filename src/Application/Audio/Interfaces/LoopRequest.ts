export interface LoopRequest
{
  readonly section: string;
  readonly occurrence?: number | null;
  readonly variant?: string | null;
}
