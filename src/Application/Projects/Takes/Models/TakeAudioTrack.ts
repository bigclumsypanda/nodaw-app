import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { TakeAudioTrackInput } from "../Types/TakeAudioTrackInput";
import { TakeNames } from "./TakeNames";

export class TakeAudioTrack
{
  private static readonly ROLES: Readonly<Record<string, string>> = { vocals: "lead", drums: "drums", bass: "bass", other: "keys", original: "keys" };
  private static readonly NAMES: Readonly<Record<string, string>> = { vocals: "vox", drums: "take-drums", bass: "take-bass", other: "take-other", original: "audio" };

  static commands(score: Score, file: WorkspaceFile, input: TakeAudioTrackInput): ScoreCommand[]
  {
    const { name, command } = TakeNames.declare(score, file);
    const used = new Set([...score.tracks.map((track) => track.name), ...score.layers.map((layer) => layer.name)]);
    const base = TakeAudioTrack.NAMES[input.stem] ?? "take";
    let track = base;

    for (let index = 2; used.has(track); index += 1) {
      track = `${base}-${index}`;
    }

    return [
      ...(command === null ? [] : [command]),
      { kind: "setTrack", track, role: TakeAudioTrack.ROLES[input.stem] ?? "lead", take: { take: name, stem: input.stem } },
      { kind: "setClip", address: { track, section: input.section, occurrence: null, variant: null }, patch: { kind: "audio", params: input.params } },
    ];
  }
}
