import { SFX_RENDER_DEFAULT_TARGET_RMS_DBFS } from "@/Application/Agents/Config/SfxToolConfig";
import { GeneratedSoundCredits } from "@/Application/Audio/Models/GeneratedSoundCredits";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { AnalysisPort, ExportSfxVariantsResult } from "@/Application/Ports/Interfaces/AnalysisPort";

import type { SoundEffect } from "../Interfaces/SoundEffect";
import type { SoundEffectAssets } from "../Interfaces/SoundEffectAssets";
import type { SoundEffectLibrary } from "./SoundEffectLibrary";
import { SoundEffectPlans } from "./SoundEffectPlans";

export class SoundEffectExporter
{
  static async export(effect: SoundEffect, context: {
    readonly analysis: Pick<AnalysisPort, "exportSfxVariants">;
    readonly assets: SoundEffectAssets;
    readonly library: Pick<SoundEffectLibrary, "sample">;
    readonly content: ContentLookup;
    readonly format: "wav" | "mp3";
  }): Promise<ExportSfxVariantsResult | null>
  {
    const count = effect.source.kind === "recipe" ? effect.source.count : effect.source.clips.length;
    const plans: RenderPlan[] = [];

    for (let index = 0; index < count; index += 1) {
      plans.push(await SoundEffectPlans.variant(effect, index, context));
    }

    const recipe = effect.source.kind === "recipe" ? effect.source.recipe : effect.source.clips[0]?.text ?? "";
    const credits = GeneratedSoundCredits.forSfxExport({ plans, sounds: context.assets.soundTexts(), recipe });

    return context.analysis.exportSfxVariants({
      plans,
      baseName: effect.name,
      targetRmsDbfs: SFX_RENDER_DEFAULT_TARGET_RMS_DBFS,
      format: context.format,
      ...(credits === null ? {} : { credits }),
    });
  }
}
