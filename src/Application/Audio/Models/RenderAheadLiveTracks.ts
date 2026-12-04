import type { RenderAheadLiveReason } from "../Types/RenderAheadLiveReason";

export class RenderAheadLiveTracks
{
  private readonly kept: Readonly<Record<RenderAheadLiveReason, Set<string>>> = { user: new Set(), editor: new Set(), clip: new Set() };

  live(track: string): boolean
  {
    return Object.values(this.kept).some((tracks) => tracks.has(track));
  }

  liveByUser(track: string): boolean
  {
    return this.kept.user.has(track);
  }

  tracks(reason: RenderAheadLiveReason): readonly string[]
  {
    return [...this.kept[reason]];
  }

  set(track: string, live: boolean, reason: RenderAheadLiveReason): boolean
  {
    const kept = this.kept[reason];

    if (live === kept.has(track)) {
      return false;
    }

    if (live) {
      kept.add(track);
    } else {
      kept.delete(track);
    }

    return true;
  }

  clear(): void
  {
    for (const tracks of Object.values(this.kept)) {
      tracks.clear();
    }
  }
}
