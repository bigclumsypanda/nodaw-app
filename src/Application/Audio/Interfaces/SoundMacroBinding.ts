export interface SoundMacroBinding
{
  readonly target: string;
  readonly min: number;
  readonly max: number;
  readonly curve: "linear" | "exp";
  // Normalized 0..1, used when the score sets none.
  readonly default: number;
}
