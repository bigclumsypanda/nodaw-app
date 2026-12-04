import { TAKE_ROUNDS } from "../Config/AudioPlanConfig";
import { MIX_ROUNDS } from "../Config/AutoMixConfig";
import type { MixNeeds } from "../Interfaces/MixNeeds";
import type { MixSources } from "../Interfaces/MixSources";

export class MixedCompilation
{
  static async settle<C>(compile: () => C, needs: (compilation: C) => MixNeeds | null, sources: MixSources): Promise<C>
  {
    let compilation = compile();

    for (let round = 0; round < MIX_ROUNDS + TAKE_ROUNDS + 1; round += 1) {
      sources.signal?.throwIfAborted();

      const waiting = needs(compilation);

      if (waiting === null || !(await MixedCompilation.step(waiting, sources))) {
        break;
      }

      sources.signal?.throwIfAborted();
      compilation = compile();
    }

    return compilation;
  }

  private static async step(waiting: MixNeeds, sources: MixSources): Promise<boolean>
  {
    const takes = waiting.takes;
    const preparing = takes.clips.length > 0 || takes.analyses.length > 0 || takes.clean.length > 0;
    const signal = sources.signal === undefined ? {} : { signal: sources.signal };
    const changed = preparing && sources.takes !== null && (await sources.takes.prepare(takes, { waitForClean: true, ...signal }));

    if (changed) {
      return true;
    }

    const unprepared = waiting.renderAhead?.tracks.filter((track) => !waiting.renderAhead?.prepared.includes(track.track)) ?? [];

    if (unprepared.length > 0 && sources.prepared?.prepareNow !== undefined && (await sources.prepared.prepareNow(unprepared, sources.signal))) {
      return true;
    }

    if (waiting.automix.pending.length === 0 || sources.stems === null) {
      return false;
    }

    return MixedCompilation.unless(sources.stems.measure(waiting.automix.pending), sources.signal);
  }

  private static unless<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T>
  {
    if (signal === undefined) {
      return work;
    }

    signal.throwIfAborted();

    return new Promise<T>((resolve, reject) => {
      const abort = (): void => reject(signal.reason instanceof Error ? signal.reason : new Error(String(signal.reason)));

      signal.addEventListener("abort", abort, { once: true });
      work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    });
  }
}
