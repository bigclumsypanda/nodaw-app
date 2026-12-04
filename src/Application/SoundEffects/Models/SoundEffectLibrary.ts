import type { SoundEffectStorePort } from "@/Application/Ports/Interfaces/SoundEffectStorePort";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import type { SoundEffect } from "../Interfaces/SoundEffect";
import type { SoundEffectRepositoryLike } from "../Interfaces/SoundEffectRepositoryLike";

export class SoundEffectLibrary
{
  private effects: readonly SoundEffect[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly repository: SoundEffectRepositoryLike | null;
  private readonly store: SoundEffectStorePort | null;

  constructor(repository: SoundEffectRepositoryLike | null, store: SoundEffectStorePort | null)
  {
    this.repository = repository;
    this.store = store;
  }

  async load(): Promise<void>
  {
    this.effects = await this.repository?.load() ?? [];
    this.notify();
  }

  list(): readonly SoundEffect[]
  {
    return this.effects;
  }

  get(name: string): SoundEffect | undefined
  {
    return this.effects.find((effect) => effect.name === name);
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  async save(effect: SoundEffect, samples: ReadonlyMap<string, Uint8Array> = new Map()): Promise<void>
  {
    for (const [name, bytes] of samples) {
      await this.store?.keepSoundEffectSample(name, Base64Bytes.encode(bytes));
    }

    await this.repository?.put(effect);
    this.effects = [effect, ...this.effects.filter((entry) => entry.name !== effect.name)];
    this.notify();
  }

  async remove(name: string): Promise<void>
  {
    await this.repository?.remove(name);
    this.effects = this.effects.filter((effect) => effect.name !== name);
    this.notify();

    const kept = this.effects.flatMap((effect) => (effect.source.kind === "generated" ? effect.source.clips.map((clip) => clip.sample) : []));

    await this.store?.pruneSoundEffectSamples(kept).catch((error: unknown) => console.warn("[nodaw] sound effect samples were not pruned", error));
  }

  async sample(name: string): Promise<Uint8Array>
  {
    if (this.store === null) {
      throw new Error("the sound effect library keeps no samples here");
    }

    return Base64Bytes.decode(await this.store.loadSoundEffectSample(name));
  }

  private notify(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
