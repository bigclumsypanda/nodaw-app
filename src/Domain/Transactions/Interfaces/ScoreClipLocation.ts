import type { ClipLine } from "@/Domain/Music/Score/Types/ScoreAst";

export type ScoreClipLocation =
  | { readonly mode: "inPlace"; readonly clip: ClipLine }
  | { readonly mode: "override"; readonly template: ClipLine | null; readonly base: ClipLine | null; readonly occurrence: number }
  | { readonly mode: "variant"; readonly template: ClipLine; readonly variant: string }
  | { readonly mode: "replace"; readonly ref: ClipLine; readonly clip: ClipLine }
  | { readonly mode: "create"; readonly clip: null };
