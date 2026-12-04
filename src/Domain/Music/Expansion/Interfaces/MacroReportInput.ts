import type { FxChainDef, MacroDef } from "../../Score/Types/ScoreAst";

export interface MacroReportInput
{
  readonly macros: ReadonlyArray<MacroDef>;
  readonly knownTracks: ReadonlySet<string>;
  readonly generatorTracks: ReadonlySet<string>;
  readonly pluginChainTracks: ReadonlySet<string>;
  readonly effects: ReadonlyArray<FxChainDef>;
  readonly scratchTracks: ReadonlyMap<string, ReadonlySet<string>>;
}
