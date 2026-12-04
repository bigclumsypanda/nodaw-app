import type { MacroBinding } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { SOUND_DRAWER_PATCH_SUFFIX } from "../Config/SoundDrawerConfig";
import type { SoundDrawerView } from "../Types/SoundDrawerView";
import type { SoundEditorView } from "../Types/SoundEditorView";
import { TrackMacroModel } from "./TrackMacroModel";
import { TrackSoundResolver } from "./TrackSoundResolver";

export class SoundDrawerModel
{
  static build(score: Score, bindings: readonly MacroBinding[], assets: ReadonlyMap<string, string>, track: string | null): SoundDrawerView
  {
    const resolved = TrackSoundResolver.resolve(score, track);

    if (resolved === null || track === null) {
      return { sound: "", kind: "none", role: "", macros: [], editor: { kind: "none" } };
    }

    const macros = TrackMacroModel.list(score, bindings, track);
    const patchName = resolved.sound.startsWith("patch/") ? resolved.sound.slice("patch/".length) : null;

    if (patchName !== null) {
      const patch = score.patches.find((candidate) => candidate.name === patchName);

      return {
        sound: resolved.sound,
        kind: "patch",
        role: resolved.role,
        macros,
        editor: patch === undefined ? { kind: "declare", name: patchName, text: "" } : { kind: "patch", name: patchName, text: patch.text },
      };
    }

    const projectKey = resolved.sound.startsWith("sfx/") ? resolved.sound.slice("sfx/".length) : resolved.sound;
    const projectText = projectKey === "" ? undefined : assets.get(projectKey);

    if (projectText !== undefined) {
      return { sound: resolved.sound, kind: "project", role: resolved.role, macros, editor: { kind: "project", name: projectKey, text: projectText } };
    }

    return {
      sound: resolved.sound,
      kind: resolved.sound === "" ? "none" : "preset",
      role: resolved.role,
      macros,
      editor: SoundDrawerModel.declareEditor(track),
    };
  }

  static declareEditor(track: string): SoundEditorView
  {
    return { kind: "declare", name: `${track}${SOUND_DRAWER_PATCH_SUFFIX}`, text: "" };
  }
}
