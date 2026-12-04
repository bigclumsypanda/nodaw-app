import type { DxParams } from "@/Application/Audio/Types/DxParams";

export type DxRecipeParseResult = { readonly ok: true; readonly params: DxParams; readonly gainDb: number } | { readonly ok: false; readonly error: string };
