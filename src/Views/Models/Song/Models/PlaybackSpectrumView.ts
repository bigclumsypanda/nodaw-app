import type { SpectrumTapTarget } from "@/Application/Audio/Interfaces/SpectrumTapTarget";
import type { EngineSpectrum } from "@/Application/Ports/Interfaces/EngineSpectrum";

import { MIX_EQ_SPECTRUM } from "../Config/MixEffectsConfig";

export class PlaybackSpectrumView
{
  private levels: EngineSpectrum | null = null;
  private readonly listeners = new Set<() => void>();
  private tapper: (target: SpectrumTapTarget | null) => void = () => undefined;

  connect(tapper: (target: SpectrumTapTarget | null) => void): void
  {
    this.tapper = tapper;
  }

  tap(target: SpectrumTapTarget | null): void
  {
    this.tapper(target);

    if (target === null) {
      this.levels = null;
      this.notify();
    }
  }

  update(next: EngineSpectrum | null): void
  {
    if (next === null && this.levels === null) {
      return;
    }

    const previous = this.levels;

    this.levels = {
      pre: PlaybackSpectrumView.held(previous?.pre, next?.pre),
      post: PlaybackSpectrumView.held(previous?.post, next?.post),
    };

    if (this.levels.pre.every((level) => level <= MIX_EQ_SPECTRUM.floorDb)) {
      this.levels = null;
    }

    this.notify();
  }

  snapshot(): EngineSpectrum | null
  {
    return this.levels;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  private static held(previous: readonly number[] | undefined, next: readonly number[] | undefined): number[]
  {
    const count = Math.max(previous?.length ?? 0, next?.length ?? 0);

    return Array.from({ length: count }, (_, band) => {
      const fallen = (previous?.[band] ?? MIX_EQ_SPECTRUM.floorDb) - MIX_EQ_SPECTRUM.fallDb;

      return Math.max(next?.[band] ?? MIX_EQ_SPECTRUM.floorDb, fallen, MIX_EQ_SPECTRUM.floorDb);
    });
  }

  private notify(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
