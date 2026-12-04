import type { MacroReportInput } from "../../Expansion/Interfaces/MacroReportInput";
import type { MacroBinding } from "../../Expansion/Types/PerformedTypes";
import { FxParamTarget } from "../../Score/Models/FxParamTarget";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";

export class MacroReporter
{
  static report(input: MacroReportInput): { macros: MacroBinding[]; diagnostics: ScoreDiagnostic[] }
  {
    const macros: MacroBinding[] = [];
    const diagnostics: ScoreDiagnostic[] = [];
    const seen = new Set<string>();

    for (const macro of input.macros) {
      const active = MacroReporter.isActive(macro.target, macro.track, input);
      macros.push({ track: macro.track, name: macro.name, target: macro.target, active });

      const key = `${macro.track}.${macro.name}`;

      if (!active && !seen.has(key)) {
        seen.add(key);
        diagnostics.push({ line: macro.line, column: 1, code: "inactive-macro", message: `Macro \`${key}\` targets missing \`${macro.target}\`.`, hint: MacroReporter.hintFor(macro.target) });
      }
    }

    return { macros, diagnostics };
  }

  private static isActive(target: string, track: string, input: MacroReportInput): boolean
  {
    if (target.startsWith("gen.")) {
      return input.generatorTracks.has(track);
    }

    if (MacroReporter.movesTrack(target)) {
      return input.knownTracks.has(track) && MacroReporter.reachesDeck(target, input.scratchTracks.get(track));
    }

    if (target.startsWith("chain.")) {
      return input.pluginChainTracks.has(track);
    }

    if (FxParamTarget.is(target)) {
      return typeof FxParamTarget.resolve(target, input.effects.find((chain) => chain.target === track)) !== "string";
    }

    return false;
  }

  private static reachesDeck(target: string, deckTargets: ReadonlySet<string> | undefined): boolean
  {
    if (deckTargets === undefined || !(target.startsWith("sound.") || target.startsWith("drum."))) {
      return true;
    }

    return deckTargets.has(target);
  }

  private static movesTrack(target: string): boolean
  {
    return ["sound.", "drum.", "mix.", "send."].some((prefix) => target.startsWith(prefix));
  }

  private static hintFor(target: string): string
  {
    if (target.startsWith("gen.")) {
      return "Generator macros need a live generator clip on the track; frozen `notes performed` clips bake their values, so re-point the macro or unfreeze the clip.";
    }

    if (MacroReporter.movesTrack(target)) {
      return "Sound, drum, mix and send macros need a `track` (or `layer`) line with that name; a scratch track plays a record deck, which only mix and send macros and the controls of its own `chain=`, `amp=` and `cab=` reach.";
    }

    if (target.startsWith("chain.")) {
      return "Plugin effect macros need the track's plugin effect chain (`chain=plugin/<alias>/<sound>`).";
    }

    if (FxParamTarget.is(target)) {
      return "Effect macros need the effect in the track's `fx` chain, by slot name or kind (`fx.glue.thr`, `fx.sat.drive`).";
    }

    return "Macro targets look like `gen.density`, `sound.cutoff`, `mix.level` or `send.space`.";
  }
}
