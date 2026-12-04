// Replayed byte-identical: the provider's prompt cache and reasoning signatures depend on the prefix.
export interface AgentTurnReplay
{
  readonly messages: readonly Readonly<Record<string, unknown>>[];
  readonly leading?: Readonly<Record<string, unknown>>;
  readonly droppedTurns?: number;
}
