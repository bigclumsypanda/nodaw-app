import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import type { SoundMacroTable } from "@/Application/Audio/Interfaces/SoundMacroTable";
import type { DependencyRef } from "@/Application/Audio/Types/DependencyRef";
import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";

import { PlanParamAccess } from "./PlanParamAccess";
import { SampleSourceResolver } from "./SampleSourceResolver";
import { SoundRecipeCompiler } from "./SoundRecipeCompiler";

export class TrackPatchCompiler
{
  static compile(input: {
    readonly patch: { readonly name: string; readonly text: string };
    readonly track: string;
    readonly sound: string | null;
    readonly fallback: string;
    readonly content: ContentLookup | null;
    readonly samples: ReadonlySet<string>;
    readonly packRefs: Map<string, DependencyRef>;
    readonly warnings: RenderPlanWarning[];
  }): { readonly instrument: InstrumentPlan; readonly macros: SoundMacroTable | null } | null
  {
    const { patch, track, fallback, warnings } = input;
    const compiled = SoundRecipeCompiler.compile(patch.text);

    if (!compiled.ok) {
      warnings.push(TrackPatchCompiler.warning(input, "unknown", `patch \`${patch.name}\` could not be compiled (${compiled.error}); using \`${fallback}\`.`));

      return null;
    }

    const recordedSources = compiled.instrument.kind === "patch" ? PlanParamAccess.patchNodes(compiled.instrument).filter((node) => node.kind === "sample") : [];

    if (!SampleSourceResolver.resolve(compiled.instrument, { track, content: input.content, samples: input.samples, packRefs: input.packRefs, warnings })) {
      warnings.push(TrackPatchCompiler.warning(input, "missing-pack", `patch \`${patch.name}\` has no playable source left; using \`${fallback}\`.`));

      return null;
    }

    if (compiled.macros === null || recordedSources.length === 0) {
      return { instrument: compiled.instrument, macros: compiled.macros };
    }

    const resolvedNodes = PlanParamAccess.patchNodes(compiled.instrument);
    const silenced = new Set(recordedSources.filter((node) => !resolvedNodes.some((resolved) => resolved.id === node.id && resolved.kind === "sample")).map((node) => node.id));
    const macros = Object.fromEntries(Object.entries(compiled.macros.macros).map(([name, binding]) => [name, binding !== null && silenced.has(binding.target.split(".")[0] ?? "") ? null : binding]));

    return { instrument: compiled.instrument, macros: { macros } };
  }

  private static warning(input: { readonly track: string; readonly sound: string | null; readonly fallback: string }, reason: RenderPlanWarning["reason"], text: string): RenderPlanWarning
  {
    return { kind: "soundSubstitution", track: input.track, requested: input.sound ?? "", resolved: input.fallback, reason, message: `track \`${input.track}\`: ${text}` };
  }
}
