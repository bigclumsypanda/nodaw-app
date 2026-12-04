import type { MacroReportInput } from "../../Expansion/Interfaces/MacroReportInput";
import { MacroReporter } from "../../Expansion/Models/MacroReporter";
import { OccurrencePlanner } from "../../Expansion/Models/OccurrencePlanner";
import type { MacroBinding } from "../../Expansion/Types/PerformedTypes";
import { ScratchTrackRules } from "../../Score/Models/ScratchTrackRules";
import type { ClipLine, Score, ScoreDiagnostic } from "../../Score/Types/ScoreAst";

export class MacroActivity
{
  static report(score: Score): { macros: MacroBinding[]; diagnostics: ScoreDiagnostic[] }
  {
    return MacroReporter.report(MacroActivity.input(score));
  }

  static inactive(score: Score): string[]
  {
    const names = MacroActivity.report(score).macros.filter((macro) => !macro.active).map((macro) => `${macro.track}.${macro.name}`);

    return [...new Set(names)];
  }

  private static input(score: Score): MacroReportInput
  {
    return {
      macros: score.macros,
      knownTracks: new Set([...score.tracks.map((track) => track.name), ...score.layers.map((layer) => layer.name)]),
      generatorTracks: MacroActivity.generatorTracks(score),
      pluginChainTracks: new Set(score.tracks.filter((track) => track.chain?.startsWith("plugin/") === true).map((track) => track.name)),
      effects: score.effects,
      scratchTracks: new Map([...ScratchTrackRules.tracks(score)].map((track) => [track, ScratchTrackRules.soundTargets(score, track)])),
    };
  }

  private static generatorTracks(score: Score): Set<string>
  {
    const tracks = new Set<string>();

    for (const entry of score.form) {
      for (const item of OccurrencePlanner.plan(score.clips, entry).planned) {
        if (MacroActivity.generates(item.clip)) {
          tracks.add(item.clip.track);
        }
      }
    }

    return tracks;
  }

  private static generates(clip: ClipLine): boolean
  {
    if (clip.kind === "audio" || clip.kind === "scratch") {
      return false;
    }

    return clip.kind !== "notes" || clip.params["performed"] !== true;
  }
}
