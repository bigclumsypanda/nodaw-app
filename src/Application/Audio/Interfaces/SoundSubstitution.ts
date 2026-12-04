export type SoundSubstitutionReason =
  | "not-shipped"
  | "unknown"
  | "missing-pack"
  | "missing-user-library"
  | "missing-plugin"
  | "plugin-version"
  | "missing-drum-lane"
  | "unmapped-drum-note"
  | "kit-on-melodic-part"
  | "unknown-articulation"
  | "unknown-chain"
  | "out-of-range"
  | "pack-changed"
  | "take-preparing"
  | "take-refused"
  | "take-quality"
  | "take-missing"
  | "missing-gear"
  | "unknown-effect";

export interface SoundSubstitution
{
  readonly requested: string;
  readonly resolved: string;
  readonly reason: SoundSubstitutionReason;
}
