import type { RenderAheadOpeningReport } from "../Interfaces/RenderAheadOpeningReport";
import type { RenderAheadTrack } from "../Interfaces/RenderAheadTrack";

export class RenderAheadOpening
{
  private state: "idle" | "awaiting" | ReadonlyMap<string, string> = "idle";

  get active(): boolean
  {
    return this.state !== "idle";
  }

  get awaiting(): boolean
  {
    return this.state === "awaiting";
  }

  begin(): void
  {
    this.state = "awaiting";
  }

  skip(): void
  {
    this.state = "idle";
  }

  take(tracks: readonly RenderAheadTrack[]): void
  {
    if (this.state === "awaiting") {
      this.state = new Map(tracks.map((track) => [track.request.key, track.track]));
    }
  }

  awaits(track: string, wanted: readonly RenderAheadTrack[], settled: (key: string) => boolean): boolean
  {
    const key = wanted.find((candidate) => candidate.track === track)?.request.key;

    return typeof this.state !== "string" && key !== undefined && this.state.has(key) && !settled(key);
  }

  report(wanted: readonly RenderAheadTrack[], settled: (key: string) => boolean): RenderAheadOpeningReport | null
  {
    if (this.state === "idle") {
      return null;
    }

    if (this.state === "awaiting") {
      return { done: 0, total: 0, preparing: [] };
    }

    const opened = this.state;
    const named = wanted.filter((track) => opened.has(track.request.key));
    const preparing = named.filter((track) => !settled(track.request.key)).map((track) => track.track);

    if (preparing.length === 0) {
      this.state = "idle";

      return null;
    }

    return { done: named.length - preparing.length, total: named.length, preparing };
  }
}
