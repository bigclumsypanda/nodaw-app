import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";
import type { EnginePort } from "@/Application/Ports/Interfaces/EnginePort";

import type { TrackMixState } from "../Interfaces/TrackMixState";

export class PlaybackTrackMix
{
  private readonly engine: EnginePort;
  private readonly planned: (track: string) => TrackPlan | undefined;
  private readonly entries = new Map<string, TrackMixState>();

  constructor(engine: EnginePort, planned: (track: string) => TrackPlan | undefined)
  {
    this.engine = engine;
    this.planned = planned;
  }

  state(track: string): TrackMixState
  {
    return this.entries.get(track) ?? { mute: false, solo: false };
  }

  async set(track: string, patch: { readonly mute?: boolean; readonly solo?: boolean }): Promise<void>
  {
    const current = this.state(track);
    const next: TrackMixState = { mute: patch.mute ?? current.mute, solo: patch.solo ?? current.solo };

    this.entries.set(track, next);
    await this.push(track, next);
  }

  async preview(track: string, change: { readonly levelDeltaDb?: number; readonly pan?: number } | null): Promise<void>
  {
    const planned = this.planned(track);

    if (planned === undefined) {
      return;
    }

    const gainDb = change?.levelDeltaDb === undefined ? planned.gainDb : planned.gainDb + change.levelDeltaDb;

    try {
      await this.engine.playbackApplyDiff({ kind: "setTrackParams", id: track, gainDb, pan: change?.pan ?? planned.pan, mute: null, solo: null });
    } catch {
    }
  }

  async reapply(): Promise<void>
  {
    for (const [track, mix] of this.entries) {
      await this.push(track, mix);
    }
  }

  snapshot(plan: RenderPlan): RenderPlan
  {
    return {
      ...plan,
      tracks: plan.tracks.map((track) => {
        const mix = this.entries.get(track.id);

        return mix === undefined ? track : { ...track, mute: mix.mute, solo: mix.solo };
      }),
    };
  }

  clear(): void
  {
    this.entries.clear();
  }

  private async push(track: string, mix: TrackMixState): Promise<void>
  {
    if (this.planned(track) === undefined) {
      return;
    }

    try {
      await this.engine.playbackApplyDiff({ kind: "setTrackParams", id: track, gainDb: null, pan: null, mute: mix.mute, solo: mix.solo });
    } catch {
    }
  }
}
