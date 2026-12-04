import { TAKE_ROUNDS } from "../Config/AudioPlanConfig";
import { MIX_ROUNDS } from "../Config/AutoMixConfig";
import type { PlaybackCompiler } from "./PlaybackCompiler";
import type { RenderAheadStore } from "./RenderAheadStore";

export class PlaybackExportBarrier
{
  private readonly session: { readonly settle: () => Promise<void>; readonly recompile: () => Promise<void> };
  private readonly store: RenderAheadStore;
  private readonly compiler: PlaybackCompiler;

  constructor(session: { readonly settle: () => Promise<void>; readonly recompile: () => Promise<void> }, store: RenderAheadStore, compiler: PlaybackCompiler)
  {
    this.session = session;
    this.store = store;
    this.compiler = compiler;
  }

  async wait(signal?: AbortSignal): Promise<void>
  {
    for (let round = 0; round < MIX_ROUNDS + TAKE_ROUNDS; round += 1) {
      await this.session.settle();
      signal?.throwIfAborted();

      if (!(await this.step(signal))) {
        break;
      }

      await this.session.recompile();
    }

    if (this.store.holdsSilent()) {
      this.store.skipOpening();
      await this.session.recompile();
      await this.session.settle();
    }
  }

  private async step(signal?: AbortSignal): Promise<boolean>
  {
    const unprepared = this.store.unprepared();

    if (unprepared.length > 0 && (await this.store.prepareNow(unprepared, signal))) {
      return true;
    }

    const pending = this.compiler.automix()?.pending ?? [];

    return pending.length > 0 && (await this.compiler.measure(pending, null));
  }
}
