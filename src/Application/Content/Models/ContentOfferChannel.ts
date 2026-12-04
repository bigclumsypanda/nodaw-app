export class ContentOfferChannel
{
  private readonly listeners = new Set<(styleCardId: string) => void>();

  offerForStyle(styleCardId: string): void
  {
    for (const listener of this.listeners) {
      listener(styleCardId);
    }
  }

  subscribe(listener: (styleCardId: string) => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }
}
