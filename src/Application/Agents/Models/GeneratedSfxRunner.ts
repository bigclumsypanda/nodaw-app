import type { SfxMetricsEntry } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { GeneratedSounds, SoundGenerationPort } from "@/Application/Ports/Interfaces/SoundGenerationPort";
import { GeneratedEffectClips } from "@/Application/SoundEffects/Models/GeneratedEffectClips";

import type { MakeSfxSet } from "../Interfaces/MakeSfxSet";
import type { GeneratedSfxSound } from "../Types/GeneratedSfxSound";
import type { MakeSfxSetResult } from "../Types/MakeSfxResult";
import { AgentSoundEffects } from "./AgentSoundEffects";
import type { MusicToolContext } from "./MusicToolContext";
import { SfxVariantPlanner } from "./SfxVariantPlanner";

export class GeneratedSfxRunner
{
  private static readonly STALE = "generation stopped: the turn was canceled or the project changed before the clips were stored";

  static soundNames(set: MakeSfxSet): readonly string[]
  {
    return Array.from({ length: set.count }, (_, index) => `${set.prefix}-${index + 1}`);
  }

  static async run(
    context: MusicToolContext,
    input: { readonly generator: SoundGenerationPort; readonly sets: readonly MakeSfxSet[]; readonly signal?: AbortSignal },
  ): Promise<{ readonly ok: true; readonly results: readonly MakeSfxSetResult[]; readonly credit: string | null } | { readonly ok: false; readonly error: string }>
  {
    const stop = (): void => {
      void input.generator.cancelSoundGeneration();
    };

    input.signal?.addEventListener("abort", stop);

    const epoch = context.assetEpoch();

    try {
      const sounds: GeneratedSfxSound[] = [];
      let credit: string | null = null;

      for (const set of input.sets) {
        if (GeneratedSfxRunner.isStale(context, epoch, input.signal)) {
          return { ok: false, error: GeneratedSfxRunner.STALE };
        }

        const generated = await input.generator.generateSounds({ prompt: set.generate ?? "", seconds: set.seconds, seeds: GeneratedSfxRunner.seeds(set) });

        credit = generated.model.attribution ?? credit;
        sounds.push(...await GeneratedSfxRunner.sounds(set, generated));
      }

      for (const sound of sounds) {
        const stale = GeneratedSfxRunner.isStale(context, epoch, input.signal);

        if (stale || !await context.addGeneratedSample(sound.asset, sound.bytes, epoch)) {
          return { ok: false, error: GeneratedSfxRunner.STALE };
        }

        // Registration crosses the native bridge; cancellation can arrive while it is pending.
        if (GeneratedSfxRunner.isStale(context, epoch, input.signal)) {
          return { ok: false, error: GeneratedSfxRunner.STALE };
        }

        context.setSound(sound.name, sound.text);
      }

      await AgentSoundEffects.keepGenerated(context, input.sets.map((set) => ({ name: set.prefix, description: set.generate ?? "", sounds: GeneratedSfxRunner.soundNames(set) })));

      return { ok: true, results: await GeneratedSfxRunner.results(context, input.sets, sounds), credit };
    } catch (error) {
      return { ok: false, error: `generation failed: ${error instanceof Error ? error.message : String(error)}` };
    } finally {
      input.signal?.removeEventListener("abort", stop);
    }
  }

  private static isStale(context: MusicToolContext, epoch: number, signal: AbortSignal | undefined): boolean
  {
    return signal?.aborted === true || context.assetEpoch() !== epoch;
  }

  private static seeds(set: MakeSfxSet): number[]
  {
    return Array.from({ length: set.count }, (_, index) => set.seed + index);
  }

  private static async sounds(set: MakeSfxSet, generated: GeneratedSounds): Promise<GeneratedSfxSound[]>
  {
    const clips = await GeneratedEffectClips.of({ name: set.prefix, prompt: set.generate ?? "", seconds: set.seconds }, generated);

    return clips.map((clip) => ({ set, ...clip }));
  }

  private static async results(context: MusicToolContext, sets: readonly MakeSfxSet[], sounds: readonly GeneratedSfxSound[]): Promise<MakeSfxSetResult[]>
  {
    const metrics = await GeneratedSfxRunner.metrics(context, sounds);

    return sets.map((set) => {
      const variants = sounds
        .map((sound, index) => ({ sound, row: metrics?.[index] ?? null }))
        .filter(({ sound }) => sound.set === set)
        .map(({ sound, row }) => ({
          id: `sfx/${sound.name}`,
          durationMs: row?.durationMs ?? null,
          rmsDbfs: row?.rmsDbfs ?? null,
          peakDbfs: row?.peakDbfs ?? null,
          attackMs: row?.attackMs ?? null,
          centroidHz: row?.centroidHz ?? null,
        }));

      return { prefix: set.prefix, source: "generated", count: variants.length, seed: set.seed, variants, rmsSpreadDb: null, peakSpreadDb: null };
    });
  }

  private static async metrics(context: MusicToolContext, sounds: readonly GeneratedSfxSound[]): Promise<readonly SfxMetricsEntry[] | null>
  {
    const analysis = context.analysisPort();
    const plans = sounds.map((sound) => SfxVariantPlanner.plans(sound.text, 1, 1, context.sfxSources()));

    if (analysis === undefined || plans.some((plan) => !plan.ok)) {
      return null;
    }

    return analysis.sfxMetrics({ plans: plans.flatMap((plan) => (plan.ok ? plan.plans : [])) }).catch(() => null);
  }
}
