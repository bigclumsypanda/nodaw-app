import type { SfxVariantReference } from "@/Application/Audio/Types/SfxVariantReference";

export type SfxRecipeResolution =
  | { readonly ok: true; readonly name: string; readonly text: string; readonly source: "project" | "builtin" | "library"; readonly variant: SfxVariantReference | null }
  | {
    readonly ok: false;
    readonly error: string;
  };
