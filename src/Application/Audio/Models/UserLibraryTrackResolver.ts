import { USER_PACK_PREFIX } from "@/Application/Content/Config/UserLibraryConfig";
import { InstalledSoundId } from "@/Application/Content/Models/InstalledSoundId";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { TrackPlanSources } from "../Interfaces/TrackPlanSources";
import type { InstrumentPlan } from "../Types/InstrumentPlan";
import { HashLane } from "./HashLane";

export class UserLibraryTrackResolver
{
  static resolve(score: Score, track: string, sound: string | null, sources: TrackPlanSources, warnings: RenderPlanWarning[]): InstrumentPlan | null
  {
    const instrumentId = sound === null ? null : InstalledSoundId.instrumentId(sound);

    if (sound === null || instrumentId === null || !instrumentId.startsWith(USER_PACK_PREFIX)) {
      return null;
    }

    const installed = sources.content?.instrument(instrumentId) ?? null;
    const packId = instrumentId.split("/")[0] ?? "";
    const hash = installed?.pack.hash ?? sources.locks.find((lock) => lock.id === packId)?.hash ?? "";
    const fingerprint = UserLibraryTrackResolver.fingerprint(score, track, sound, hash);

    if (installed !== null) {
      sources.fingerprints.set(track, fingerprint);

      return null;
    }

    const frozen = sources.plugins?.frozen.find((stem) => stem.track === track && stem.fingerprint === fingerprint);

    if (frozen === undefined) {
      return null;
    }

    warnings.push({
      kind: "soundSubstitution",
      track,
      requested: sound,
      resolved: "",
      reason: "missing-user-library",
      message: `track \`${track}\`: your library for \`${sound}\` is not on this computer; playing the track's frozen stem (its inserts and mix still play live).`,
    });

    return { kind: "stem", gainDb: 0, params: { path: `@frozen/${frozen.hash}.wav` } };
  }

  private static fingerprint(score: Score, track: string, sound: string, hash: string): string
  {
    const first = new HashLane(0x811c9dc5);
    const second = new HashLane(0x811c9dc5 ^ 0x5bd1e995);

    const strip = <T extends { readonly line: number }>(entry: T): Omit<T, "line"> => {
      const { line: _line, ...rest } = entry;

      return rest;
    };

    const names = new Set([track, ...score.layers.filter((layer) => layer.parent === track).map((layer) => layer.name)]);

    const parts = [
      JSON.stringify({ sound, hash, track: score.tracks.filter((entry) => entry.name === track).map(strip), layers: score.layers.filter((layer) => names.has(layer.name)).map(strip) }),
      JSON.stringify(score.clips.filter((clip) => names.has(clip.track)).map(strip)),
      JSON.stringify(score.macros.filter((macro) => names.has(macro.track)).map(strip)),
      JSON.stringify({ header: score.header, form: score.form.map(strip), sections: score.sections.map(strip), chords: score.chords.map(strip) }),
    ];

    for (const part of parts) {
      first.string(part);
      second.string(part);
      second.number(part.length);
    }

    return `${first.hex()}${second.hex()}`;
  }
}
