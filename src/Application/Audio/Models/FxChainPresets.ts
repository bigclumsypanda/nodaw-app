import { ScoreFxParser } from "@/Domain/Music/Score/Models/ScoreFxParser";
import type { FxChainDef, FxSlotDef, ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";

import { FX_CHAIN_PRESETS } from "../Config/FxChainPresetsConfig";

export class FxChainPresets
{
  static slots(name: string): FxSlotDef[]
  {
    const preset = FX_CHAIN_PRESETS[name];

    if (preset === undefined) {
      return [];
    }

    const chains: FxChainDef[] = [];
    const diagnostics: ScoreDiagnostic[] = [];

    ScoreFxParser.parse(`fx preset = ${preset.chain}`, 0, chains, diagnostics);

    return [...(chains[0]?.slots ?? [])];
  }
}
