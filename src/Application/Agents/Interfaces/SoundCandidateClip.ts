import type { ClipKind } from "@/Domain/Music/Score/Types/ScoreAst";

export interface SoundCandidateClip
{
  readonly kind: ClipKind;
  readonly pattern?: string;
  readonly params?: Readonly<Record<string, string | number | boolean>>;
}
