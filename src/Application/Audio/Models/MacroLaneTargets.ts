import { AutomationRanges } from "@/Domain/Music/Score/Models/AutomationRanges";
import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import { MacroValueMath } from "@/Domain/Music/Score/Models/MacroValueMath";
import type { MacroDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { PlacedLaneTarget } from "../Interfaces/PlacedLaneTarget";
import type { SoundMacroTable } from "../Interfaces/SoundMacroTable";
import type { TrackPlan } from "../Types/TrackPlan";
import { FxMacroValues } from "./FxMacroValues";
import { SoundMacroMapper } from "./SoundMacroMapper";
import { TrackLaneTargets } from "./TrackLaneTargets";

export class MacroLaneTargets
{
  static resolve(
    score: Score,
    target: string,
    track: TrackPlan,
    context: { readonly fxSlots: ReadonlyMap<number, number> | undefined; readonly soundMacros: SoundMacroTable | null },
  ): PlacedLaneTarget | null
  {
    const macro = AutomationRanges.isMacro(target) ? score.macros.find((candidate) => candidate.track === track.id && candidate.name === target) : undefined;

    if (macro === undefined) {
      return null;
    }

    const at = (value01: number): number => Number.parseFloat(MacroValueMath.denormalize(macro, value01));

    if (macro.target === "sound.cutoff") {
      return MacroLaneTargets.cutoff(macro, track, context.soundMacros, at);
    }

    const bound = MacroLaneTargets.BOUND[macro.target] ?? (FxParamTarget.is(macro.target) ? macro.target : null);
    const placed = bound === null ? null : TrackLaneTargets.resolve(score, bound, track, context.fxSlots);

    if (placed === null) {
      return null;
    }

    const offset = macro.target === "mix.level" ? (FxMacroValues.value(macro) ?? 0) : 0;

    return { ...placed, value: (value01) => placed.value(at(value01) - offset) };
  }

  private static readonly BOUND: Readonly<Record<string, string>> = { "mix.level": "level", "mix.pan": "pan", "send.space": "space", "send.room": "room" };

  private static cutoff(macro: MacroDef, track: TrackPlan, source: SoundMacroTable | null, at: (value01: number) => number): PlacedLaneTarget | null
  {
    const hz = (value01: number): number | null => SoundMacroMapper.resolveTarget(source, [{ ...macro, defaultValue: String(at(value01)) }], "sound.cutoff");

    if (track.instrument.kind !== "synth" || hz(0.5) === null) {
      return null;
    }

    return { owner: track.id, scope: null, target: "filterCutoffHz", exp: true, value: (value01) => hz(value01) ?? 0 };
  }
}
