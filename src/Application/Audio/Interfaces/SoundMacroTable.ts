import type { SoundMacroBinding } from "./SoundMacroBinding";

export interface SoundMacroTable
{
  // A null binding explicitly disables a named macro, including semantic fallback.
  readonly macros: Readonly<Record<string, SoundMacroBinding | null>>;
}
