export interface ListenRangeRequest
{
  readonly section?: string | null;
  readonly occurrence?: number | null;
  readonly variant?: string | null;
  readonly fromBar?: number | null;
  readonly toBar?: number | null;
  readonly fromMs?: number | null;
  readonly toMs?: number | null;
  readonly sound?: string | null;
}

export type ListenRangeResult = { readonly ok: true; readonly fromFrame: number; readonly toFrame: number; readonly label: string } | { readonly ok: false; readonly error: string };
