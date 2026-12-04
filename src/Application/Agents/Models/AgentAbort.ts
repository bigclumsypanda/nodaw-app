export class AgentAbort
{
  static isAbortError(value: unknown): boolean
  {
    if (value instanceof DOMException) {
      return value.name === "AbortError";
    }

    return (
      value instanceof Error
      && (value.name === "AbortError"
        || value.message.toLowerCase().includes("aborted")
        || value.message.toLowerCase().includes("abort"))
    );
  }

  static abortError(signals: readonly (AbortSignal | undefined)[]): Error
  {
    for (const signal of signals) {
      const reason: unknown = signal?.reason;

      if (reason instanceof Error) {
        return reason;
      }
    }

    return new DOMException("Aborted", "AbortError");
  }
}
