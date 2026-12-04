import type { PlaybackAuditionState } from "@/Application/Audio/Interfaces/PlaybackAuditionState";
import type { PlaybackSnapshot } from "@/Application/Audio/Interfaces/PlaybackSnapshot";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

import { PLAYBACK_HISTORY_LIMIT } from "../Config/PlaybackHistory";

export class PlaybackAudition
{
  private readonly history: PlaybackSnapshot[] = [];
  private readonly getPlan: () => RenderPlan | null;
  private readonly applyPlan: (plan: RenderPlan) => Promise<void>;
  private baseline: RenderPlan | null = null;
  private activePlan: RenderPlan | null = null;
  private current: PlaybackAuditionState = { pinned: false, comparing: false, available: false };
  private readonly listeners = new Set<() => void>();

  constructor(getPlan: () => RenderPlan | null, applyPlan: (plan: RenderPlan) => Promise<void>)
  {
    this.getPlan = getPlan;
    this.applyPlan = applyPlan;
  }

  state(): PlaybackAuditionState
  {
    return this.current;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  record(revision: number | null, plan: RenderPlan): void
  {
    this.history.push({ revision, plan });

    if (this.history.length > PLAYBACK_HISTORY_LIMIT) {
      this.history.shift();
    }

    this.changed();
  }

  previous(): RenderPlan | null
  {
    return this.history[this.history.length - 1]?.plan ?? null;
  }

  at(revision: number): RenderPlan | null
  {
    for (let index = this.history.length - 1; index >= 0; index -= 1) {
      const entry = this.history[index];

      if (entry?.revision === revision) {
        return entry.plan;
      }
    }

    return null;
  }

  before(revision: number): RenderPlan | null
  {
    let match: RenderPlan | null = null;

    for (const entry of this.history) {
      if (entry.revision !== null && entry.revision < revision) {
        match = entry.plan;
      }
    }

    return match;
  }

  pinBaseline(): void
  {
    this.baseline = this.getPlan();
    this.changed();
  }

  async unpin(): Promise<void>
  {
    const current = this.getPlan();

    if (this.activePlan !== null && current !== null) {
      await this.applyPlan(current);
    }

    this.baseline = null;
    this.activePlan = null;
    this.changed();
  }

  canAudition(): boolean
  {
    return this.baseline !== null || this.previous() !== null;
  }

  get active(): RenderPlan | null
  {
    return this.activePlan;
  }

  end(): void
  {
    this.activePlan = null;
    this.changed();
  }

  clear(): void
  {
    this.history.length = 0;
    this.baseline = null;
    this.activePlan = null;
    this.changed();
  }

  async toggle(): Promise<"previous" | "current" | "none">
  {
    if (this.activePlan !== null) {
      const current = this.getPlan();

      if (current === null) {
        return "none";
      }

      await this.applyPlan(current);
      this.activePlan = null;
      this.changed();

      return "current";
    }

    const target = this.baseline ?? this.previous();

    if (target === null) {
      return "none";
    }

    await this.applyPlan(target);
    this.activePlan = target;
    this.changed();

    return "previous";
  }

  async playBefore(): Promise<"previous" | "none">
  {
    if (this.activePlan !== null) {
      return "previous";
    }

    const side = await this.toggle();

    return side === "previous" ? "previous" : "none";
  }

  async playAfter(): Promise<"current" | "none">
  {
    if (this.activePlan === null) {
      return "current";
    }

    const side = await this.toggle();

    return side === "current" ? "current" : "none";
  }

  async playPlan(target: RenderPlan): Promise<void>
  {
    await this.applyPlan(target);
    this.activePlan = target;
    this.changed();
  }

  private changed(): void
  {
    const next: PlaybackAuditionState = { pinned: this.baseline !== null, comparing: this.activePlan !== null, available: this.canAudition() };
    const same = next.pinned === this.current.pinned && next.comparing === this.current.comparing && next.available === this.current.available;

    if (same) {
      return;
    }

    this.current = next;

    for (const listener of this.listeners) {
      listener();
    }
  }
}
