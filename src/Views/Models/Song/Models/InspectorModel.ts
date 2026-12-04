import type { MacroBinding } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { InspectorPartView, InspectorView } from "../Types/InspectorView";
import type { SongPartRef, SongSelection } from "../Types/SongSelection";
import { TrackMacroModel } from "./TrackMacroModel";
import { TrackSoundResolver } from "./TrackSoundResolver";

export class InspectorModel
{
  static build(score: Score, bindings: readonly MacroBinding[], selection: SongSelection): InspectorView
  {
    const resolved = TrackSoundResolver.resolve(score, selection.track);

    return {
      track: resolved === null ? null : { ...resolved, kind: InspectorModel.soundKind(resolved.sound) },
      part: InspectorModel.part(score, selection.part),
      macros: TrackMacroModel.list(score, bindings, selection.track),
    };
  }

  private static part(score: Score, ref: SongPartRef | null): InspectorPartView | null
  {
    if (ref === null) {
      return null;
    }

    const entry = score.form.find((candidate) => candidate.section === ref.section && (candidate.variant ?? null) === (ref.variant ?? null) && candidate.occurrence === ref.occurrence);

    const section = score.sections.find((candidate) => candidate.name === ref.section);
    const key = section?.keyTonic === null || section?.keyTonic === undefined ? null : `${section.keyTonic}:${section.keyMode ?? "ionian"}`;

    return {
      label: `${ref.section}#${ref.occurrence}${ref.variant === null ? "" : `/${ref.variant}`}`,
      bars: entry?.bars ?? null,
      keyOverride: key,
      tempoOverride: section?.tempo ?? null,
    };
  }

  private static soundKind(sound: string): "preset" | "patch" | "none"
  {
    if (sound === "") {
      return "none";
    }

    return sound.startsWith("patch/") ? "patch" : "preset";
  }
}
