import type { ZzfxParams } from "@/Application/Audio/Types/ZzfxParams";

import { PATCH_ZZFX_FIELDS } from "../Config/PatchRecipeVocabulary";

export class ZzfxParamArray
{
  static toParams(numbers: readonly number[]): ZzfxParams
  {
    if (numbers.length !== PATCH_ZZFX_FIELDS.length) {
      throw new Error(`zzfx array must hold exactly ${PATCH_ZZFX_FIELDS.length} numbers, got ${numbers.length}`);
    }

    const params: Record<string, number> = {};

    PATCH_ZZFX_FIELDS.forEach((entry, index) => {
      const value = numbers[index]!;

      if (!Number.isFinite(value)) {
        throw new Error(`zzfx array value at index ${index} must be a finite number, got ${String(value)}`);
      }

      params[entry.field] = value;
    });

    return params as unknown as ZzfxParams;
  }

  static toArray(params: ZzfxParams): number[]
  {
    return PATCH_ZZFX_FIELDS.map((entry) => {
      const value = (params as unknown as Record<string, unknown>)[entry.field];

      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`zzfx field \`${entry.field}\` must be a finite number, got ${String(value)}`);
      }

      return value;
    });
  }
}
