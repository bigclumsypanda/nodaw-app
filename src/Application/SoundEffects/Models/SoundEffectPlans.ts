import { SfxVariantPlanner } from "@/Application/Agents/Models/SfxVariantPlanner";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";

import type { SoundEffect } from "../Interfaces/SoundEffect";
import type { SoundEffectAssets } from "../Interfaces/SoundEffectAssets";
import type { SoundEffectLibrary } from "./SoundEffectLibrary";

export class SoundEffectPlans
{
  static async variant(
    effect: SoundEffect,
    index: number,
    context: { readonly assets: SoundEffectAssets; readonly library: Pick<SoundEffectLibrary, "sample">; readonly content: ContentLookup },
  ): Promise<RenderPlan>
  {
    const { source } = effect;
    const { assets, library, content } = context;

    if (source.kind === "recipe") {
      return SoundEffectPlans.first(SfxVariantPlanner.plans(source.recipe, source.seed, source.count, { content, samples: assets.registeredSamples() }), index);
    }

    const clip = source.clips[index];

    if (clip === undefined) {
      throw new Error(`${effect.name} has no variant ${index + 1}`);
    }

    if (!assets.registeredSamples().has(clip.sample)) {
      const bytes = assets.sample(clip.sample) ?? await library.sample(clip.sample);

      await assets.addGeneratedSample(clip.sample, bytes);
    }

    return SoundEffectPlans.first(SfxVariantPlanner.plans(clip.text, 1, 1, { content, samples: assets.registeredSamples() }), 0);
  }

  private static first(planned: { readonly ok: true; readonly plans: RenderPlan[] } | { readonly ok: false; readonly error: string }, index: number): RenderPlan
  {
    if (!planned.ok) {
      throw new Error(planned.error);
    }

    const plan = planned.plans[index];

    if (plan === undefined) {
      throw new Error(`no variant ${index + 1}`);
    }

    return plan;
  }
}
