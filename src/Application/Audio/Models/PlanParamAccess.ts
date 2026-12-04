import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";
import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import { NumericClamp } from "@/Shared/Lib/Models/NumericClamp";

import { PATCH_INTEGER_FIELDS, PATCH_RANGES } from "../Config/PatchRecipeRanges";
import { PATCH_SETTABLE_FIELDS } from "../Config/PatchRecipeVocabulary";

export class PlanParamAccess
{
  static patchNodes(instrument: InstrumentPlan): PatchNode[]
  {
    return (instrument.params as { nodes: PatchNode[] }).nodes;
  }

  static clampCutoff(value: number): number
  {
    return NumericClamp.clamp(value, 20, 20_000);
  }

  static readPatchField(node: PatchNode, field: string): number | null
  {
    const settable = PATCH_SETTABLE_FIELDS[node.kind] ?? [];

    if (!settable.includes(field)) {
      return null;
    }

    const carrier = node.kind === "zzfx" ? (node.params as unknown as Record<string, unknown>) : (node as unknown as Record<string, unknown>);
    const value = carrier[field];

    return typeof value === "number" ? value : null;
  }

  static writePatchField(nodes: PatchNode[], target: string, value: number): void
  {
    const separator = target.indexOf(".");
    const id = separator === -1 ? target : target.slice(0, separator);
    const field = separator === -1 ? "" : target.slice(separator + 1);
    const node = nodes.find((candidate) => candidate.id === id);

    if (node === undefined) {
      return;
    }

    const range = PATCH_RANGES[node.kind]?.[field];

    if (range === undefined) {
      return;
    }

    const clamped = NumericClamp.clamp(value, range[0], range[1]);

    // Integer-typed fields (frames, octave, semitone, shape) must stay whole or the engine's wire deserialization rejects the plan.
    const carrier = node.kind === "zzfx" ? (node.params as unknown as Record<string, number>) : (node as unknown as Record<string, number>);

    carrier[field] = PATCH_INTEGER_FIELDS.has(field) ? Math.round(clamped) : clamped;
  }
}
