export interface NoDawToolHandlerContext
{
  readonly contextKey: string;
  readonly signal?: AbortSignal;
  readonly isCurrent: () => boolean;
  readonly remote?: boolean;
}
