import { GEAR_MACROS, INSTRUMENT_CHAIN_MACROS } from "../../Expansion/Config/InstrumentChainMacros";
import { NO_GEAR } from "../../Score/Config/ScorePatterns";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { ClipLine, LayerDef, Score, ScoreDiagnostic, TrackDef } from "../../Score/Types/ScoreAst";

export class ScratchTrackRules
{
  static tracks(score: Pick<Score, "clips">): ReadonlySet<string>
  {
    return new Set(score.clips.filter((clip) => clip.kind === "scratch").map((clip) => clip.track));
  }

  static soundTargets(score: Pick<Score, "tracks" | "gear">, track: string): ReadonlySet<string>
  {
    const definition = score.tracks.find((candidate) => candidate.name === track);

    if (definition === undefined) {
      return new Set();
    }

    const targets = new Set(definition.chain === null ? [] : (INSTRUMENT_CHAIN_MACROS[definition.chain] ?? []));
    const declared = (kind: "amp" | "cab", alias: string | null): boolean => score.gear.some((gear) => gear.kind === kind && gear.alias === alias);

    if (definition.amp === NO_GEAR) {
      targets.delete(GEAR_MACROS.amp);
    } else if (declared("amp", definition.amp)) {
      targets.add(GEAR_MACROS.amp);
    }

    if (declared("cab", definition.cab)) {
      targets.add(GEAR_MACROS.cab);
    }

    return targets;
  }

  static check(tracks: TrackDef[], layers: readonly LayerDef[], clips: ClipLine[], diagnostics: ScoreDiagnostic[]): void
  {
    const scratch = ScratchTrackRules.tracks({ clips });

    const refuse = (clip: ClipLine, message: string, hint: string): void => {
      diagnostics.push(ScoreLineReader.fail(clip.line, 1, "syntax", message, hint));
      clips.splice(clips.indexOf(clip), 1);
    };

    for (const clip of [...clips]) {
      if (clip.kind === "scratch" && layers.some((layer) => layer.name === clip.track)) {
        refuse(clip, `Scratch clips play on a track, not on layer \`${clip.track}\`.`, "Give the scratches a track of their own: `track scr role=fx`.");
      } else if (clip.kind !== "scratch" && scratch.has(clip.track)) {
        refuse(
          clip,
          `Track \`${clip.track}\` plays scratch clips; this ${clip.kind} clip needs a track of its own.`,
          "A scratch track plays a record deck, which hears no notes: put the part on another track.",
        );
      }
    }

    for (const track of tracks.filter((candidate) => candidate.sound === "" && candidate.take === null)) {
      if (clips.some((clip) => clip.track === track.name && clip.kind === "scratch")) {
        continue;
      }

      diagnostics.push(
        ScoreLineReader.fail(
          track.line,
          1,
          "syntax",
          `Track \`${track.name}\` misses sound or role.`,
          "Write e.g. `track bass sound=sfz/vcsl/upright role=bass`; only a scratch track may leave its sound to its clips' `sample=`.",
        ),
      );

      tracks.splice(tracks.indexOf(track), 1);
    }
  }
}
