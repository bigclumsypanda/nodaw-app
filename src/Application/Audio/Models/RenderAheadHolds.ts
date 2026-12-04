import { RENDER_AHEAD_MEASURE_HOLD_MS } from "../Config/RenderAheadConfig";
import type { RenderAheadTrack } from "../Interfaces/RenderAheadTrack";

export class RenderAheadHolds
{
  private readonly until = new Map<string, number>();

  follow(tracks: readonly RenderAheadTrack[], now: number): void
  {
    const keys = new Set(tracks.map((track) => track.request.key));

    for (const key of this.until.keys()) {
      if (!keys.has(key)) {
        this.until.delete(key);
      }
    }

    for (const key of keys) {
      if (!this.until.has(key)) {
        this.until.set(key, now + RENDER_AHEAD_MEASURE_HOLD_MS);
      }
    }
  }

  holds(key: string): boolean
  {
    return (this.until.get(key) ?? 0) > Date.now();
  }

  earliest(keys: readonly string[]): number | null
  {
    const ends = keys.map((key) => this.until.get(key) ?? 0).filter((end) => end > Date.now());

    return ends.length === 0 ? null : Math.min(...ends);
  }
}
