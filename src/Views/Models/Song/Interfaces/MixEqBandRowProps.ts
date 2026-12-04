import type { FxEqBandDef } from "@/Domain/Music/Score/Types/ScoreAst";

export interface MixEqBandRowProps
{
  readonly band: FxEqBandDef;
  readonly index: number;
  readonly color: string;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onSelect: () => void;
  readonly onChange: (patch: Partial<FxEqBandDef>) => void;
  readonly onRemove: () => void;
}
