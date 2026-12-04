import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import type { ZzfxParams } from "@/Application/Audio/Types/ZzfxParams";
import { StrictDecimal } from "@/Shared/Lib/Models/StrictDecimal";

import { PATCH_ZZFX_FIELDS } from "../Config/PatchRecipeVocabulary";
import { DEFAULT_ZZFX } from "../Config/ZzfxDefaults";
import { ZzfxParamArray } from "./ZzfxParamArray";

export class ZzfxNodeBuilder
{
  static readonly ALIASES: readonly string[] = PATCH_ZZFX_FIELDS.flatMap((entry) => entry.aliases);

  static build(id: string, args: Map<string, string>): { ok: true; nodes: PatchNode[] } | { ok: false; error: string }
  {
    const params: ZzfxParams = ZzfxParamArray.toParams(DEFAULT_ZZFX);

    for (const [key, text] of args) {
      const entry = PATCH_ZZFX_FIELDS.find((candidate) => candidate.aliases.includes(key));

      if (entry === undefined) {
        return { ok: false, error: `patch \`${id}\`: unknown zzfx parameter \`${key}\`` };
      }

      const value = StrictDecimal.parse(text);

      if (value === null) {
        return { ok: false, error: `patch \`${id}\`: ${key} must be a number` };
      }

      if (entry.field === "shape" && !Number.isInteger(value)) {
        return { ok: false, error: `patch \`${id}\`: ${key} must be a whole number` };
      }

      params[entry.field] = value;
    }

    return { ok: true, nodes: [{ kind: "zzfx", id, params }] };
  }
}
