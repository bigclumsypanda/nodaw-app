import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";
import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import type { PatchParams } from "@/Application/Audio/Types/PatchParams";

import { PROJECT_SAMPLE_PATH } from "../Config/SampleSourceConfig";
import type { SampleSourceInput } from "../Interfaces/SampleSourceInput";
import { PatchRecipeValidator } from "./PatchRecipeValidator";

export class SampleSourceResolver
{
  static resolve(instrument: InstrumentPlan, input: SampleSourceInput): boolean
  {
    if (instrument.kind !== "patch") {
      return true;
    }

    const params = instrument.params as PatchParams;

    if (!params.nodes.some((node) => node.kind === "sample" && (node.sound !== "" || node.path.startsWith(PROJECT_SAMPLE_PATH)))) {
      return true;
    }

    const silenced = new Set<string>();
    const nodes = params.nodes.map((node) => SampleSourceResolver.node(node, input, silenced));
    const macros = (params.macros ?? []).filter((macro) => !silenced.has(macro.node));
    const varies = (params.varies ?? []).filter((vary) => !silenced.has(vary.node));
    const playable = nodes.some((node) => SampleSourceResolver.isSource(node) && !silenced.has(node.id));

    instrument.params = { ...params, nodes, ...(params.macros === undefined ? {} : { macros }), ...(params.varies === undefined ? {} : { varies }) };

    return playable && PatchRecipeValidator.validate(nodes, macros, varies) === null;
  }

  private static node(node: PatchNode, input: SampleSourceInput, silenced: Set<string>): PatchNode
  {
    if (node.kind !== "sample") {
      return node;
    }

    if (node.path.startsWith(PROJECT_SAMPLE_PATH)) {
      return SampleSourceResolver.projectSample(node, input, silenced);
    }

    if (node.sound === "") {
      return node;
    }

    const resolution = SoundPresetCatalog.resolveWithContent(node.sound, "fx", input.content);
    const sample = resolution.substitution === null ? resolution.preset.sample : undefined;

    if (sample === undefined) {
      input.warnings.push({
        kind: "soundSubstitution",
        track: input.track,
        requested: node.sound,
        resolved: "",
        reason: resolution.substitution?.reason ?? "unknown",
        message: `track \`${input.track}\`: sample \`${node.sound}\` is not an installed library sound; its \`${node.id}\` source is silent.`,
      });

      silenced.add(node.id);

      return { kind: "noise", id: node.id, level: 0 };
    }

    if (resolution.dependency !== null) {
      input.packRefs.set(resolution.dependency.id, { id: resolution.dependency.id, version: resolution.dependency.version, hash: resolution.dependency.hash });
    }

    return { ...node, path: sample };
  }

  private static isSource(node: PatchNode): boolean
  {
    return node.kind === "osc" || node.kind === "noise" || node.kind === "zzfx" || node.kind === "sample";
  }

  private static projectSample(node: PatchNode & { readonly kind: "sample" }, input: SampleSourceInput, silenced: Set<string>): PatchNode
  {
    const name = node.path.slice(PROJECT_SAMPLE_PATH.length);

    if (input.samples.has(name)) {
      return node;
    }

    input.warnings.push({
      kind: "soundSubstitution",
      track: input.track,
      requested: name,
      resolved: "",
      reason: "unknown",
      message: `track \`${input.track}\`: generated sample \`${name}\` is not in the project; its \`${node.id}\` source is silent.`,
    });

    silenced.add(node.id);

    return { kind: "noise", id: node.id, level: 0 };
  }
}
