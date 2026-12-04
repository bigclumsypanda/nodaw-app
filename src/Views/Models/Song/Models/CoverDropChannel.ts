export class CoverDropChannel
{
  private receiver: ((paths: readonly string[]) => void) | null = null;

  listen(receiver: (paths: readonly string[]) => void): () => void
  {
    this.receiver = receiver;

    return () => {
      if (this.receiver === receiver) {
        this.receiver = null;
      }
    };
  }

  deliver(paths: readonly string[]): void
  {
    this.receiver?.(paths);
  }
}
