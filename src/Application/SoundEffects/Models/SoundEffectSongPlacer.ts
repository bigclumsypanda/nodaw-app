import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { SOUND_EFFECT_HIT } from "../Config/SoundEffectConfig";

export class SoundEffectSongPlacer
{
  static place(files: ProjectFileService, input: { readonly reference: string; readonly name: string }): { readonly track: string } | { readonly error: string }
  {
    if (files.editLock.state().locked) {
      return { error: "locked" };
    }

    const score = ScoreParser.parse({ text: files.currentSong()?.score ?? "" });
    const section = score.form[0]?.section;

    if (section === undefined) {
      return { error: "no-section" };
    }

    const used = new Set([...score.tracks.map((track) => track.name), ...score.layers.map((layer) => layer.name)]);
    let track = input.name;

    for (let index = 2; used.has(track); index += 1) {
      track = `${input.name}-${index}`;
    }

    const commands: ScoreCommand[] = [
      { kind: "setTrack", track, role: "fx", sound: input.reference },
      { kind: "setClip", address: { track, section, occurrence: null, variant: null }, patch: { kind: "notes", pattern: SOUND_EFFECT_HIT, params: { repeat: "off" } } },
    ];

    const outcome = files.applyScoreTransaction(commands, { source: "user" });

    return outcome.ok ? { track } : { error: outcome.error };
  }
}
