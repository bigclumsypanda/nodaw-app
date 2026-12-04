import { RENDER_AHEAD_MEMORY_RETRIES, RENDER_AHEAD_MEMORY_RETRY_MS, RENDER_AHEAD_NO_MEMORY } from "../Config/RenderAheadConfig";

export class RenderAheadMemoryRetries
{
  private readonly tries = new Map<string, number>();

  retry(key: string, error: unknown, again: () => void): boolean
  {
    const tries = this.tries.get(key) ?? 0;

    if (!RENDER_AHEAD_NO_MEMORY.test(error instanceof Error ? error.message : String(error)) || tries >= RENDER_AHEAD_MEMORY_RETRIES) {
      this.tries.delete(key);

      return false;
    }

    this.tries.set(key, tries + 1);
    setTimeout(again, RENDER_AHEAD_MEMORY_RETRY_MS);

    return true;
  }

  forget(key: string): void
  {
    this.tries.delete(key);
  }
}
