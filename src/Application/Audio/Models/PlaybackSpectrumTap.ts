import type { EnginePort } from "@/Application/Ports/Interfaces/EnginePort";
import type { EngineSpectrumTap } from "@/Application/Ports/Interfaces/EngineSpectrumTap";

import type { PlayingEffects } from "../Interfaces/PlayingEffects";
import type { SpectrumTapTarget } from "../Interfaces/SpectrumTapTarget";

export class PlaybackSpectrumTap
{
  private readonly engine: Pick<EnginePort, "playbackSetSpectrumTap">;
  private playing: PlayingEffects | null = null;
  private target: SpectrumTapTarget | null = null;
  private sent = "";

  constructor(engine: Pick<EnginePort, "playbackSetSpectrumTap">)
  {
    this.engine = engine;
  }

  async set(target: SpectrumTapTarget | null): Promise<void>
  {
    this.target = target;
    await this.reapply();
  }

  async follow(playing: PlayingEffects): Promise<void>
  {
    this.playing = playing;
    await this.reapply();
  }

  private async reapply(): Promise<void>
  {
    const tap = this.resolve();
    const key = tap === null ? "" : `${tap.track}/${tap.insert}`;

    if (key === this.sent) {
      return;
    }

    this.sent = key;
    await this.engine.playbackSetSpectrumTap(tap);
  }

  private resolve(): EngineSpectrumTap | null
  {
    if (this.target === null || this.playing === null) {
      return null;
    }

    const { track, slot } = this.target;
    const index = this.playing.plan.tracks.findIndex((candidate) => candidate.id === track);
    const insert = this.playing.effectInserts.get(track)?.get(slot);

    return index < 0 || insert === undefined ? null : { track: index, insert };
  }
}
