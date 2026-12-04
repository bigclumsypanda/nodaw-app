import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

import { GENERATED_MODEL_CREDITS } from "../Config/GeneratedSoundConfig";
import { PROJECT_SAMPLE_PATH } from "../Config/SampleSourceConfig";
import { GeneratedSoundLine } from "./GeneratedSoundLine";
import { PlanParamAccess } from "./PlanParamAccess";

export class GeneratedSoundCredits
{
  static of(plan: RenderPlan, sounds: ReadonlyMap<string, string>): readonly string[]
  {
    const assets = new Set(
      plan.tracks.flatMap((track) => (track.instrument.kind === "patch" ? PlanParamAccess.patchNodes(track.instrument) : []))
        .flatMap((node) => (node.kind === "sample" && node.path.startsWith(PROJECT_SAMPLE_PATH) ? [node.path.slice(PROJECT_SAMPLE_PATH.length)] : [])),
    );

    const credits = new Set<string>();

    for (const recipe of sounds.values()) {
      const info = GeneratedSoundLine.read(recipe);
      const plays = [...assets].some((asset) => recipe.includes(`asset=${asset}`));
      const credit = info === null ? undefined : GENERATED_MODEL_CREDITS[info.model.split("/")[0] ?? ""];

      if (plays && credit !== undefined) {
        credits.add(credit);
      }
    }

    return [...credits];
  }

  static forSfxExport(input: { readonly plans: readonly RenderPlan[]; readonly sounds: ReadonlyMap<string, string>; readonly recipe: string }): string | null
  {
    const own = GeneratedSoundLine.read(input.recipe);
    const ownCredit = own === null ? undefined : GENERATED_MODEL_CREDITS[own.model.split("/")[0] ?? ""];
    const credits = new Set([...input.plans.flatMap((plan) => GeneratedSoundCredits.of(plan, input.sounds)), ...(ownCredit === undefined ? [] : [ownCredit])]);

    return credits.size === 0 ? null : [...credits].map((credit) => `Generated sounds: ${credit}`).join("\n");
  }
}
