import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

export interface MixEffectLibraryProps
{
  readonly target: string;
  readonly slots: readonly FxSlotDef[];
  readonly role: string | null;
  readonly disabled: boolean;
  readonly onWrite: (slots: readonly FxSlotDef[]) => void;
  readonly onPick: (slot: number) => void;
}
