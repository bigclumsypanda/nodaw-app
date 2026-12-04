import type { SongEffectsFocusState } from "../Types/SongEffectsFocusState";

export class SongEffectsFocus
{
  private current: SongEffectsFocusState | null = null;
  private shows = 0;
  private readonly listeners = new Set<() => void>();

  state(): SongEffectsFocusState | null
  {
    return this.current;
  }

  shown(): number
  {
    return this.shows;
  }

  show(target: string, slot: number): void
  {
    this.shows += 1;
    this.current = { target, slot };
    this.notify();
  }

  open(target: string, slot: number): void
  {
    this.set({ target, slot });
  }

  close(): void
  {
    this.set(null);
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  private set(next: SongEffectsFocusState | null): void
  {
    if (next?.target === this.current?.target && next?.slot === this.current?.slot) {
      return;
    }

    this.current = next;
    this.notify();
  }

  private notify(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
