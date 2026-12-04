import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";
import type { NoteEvent } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { REVERSE_TECHNIQUE, SFIZZ_KIND } from "../Config/ReverseTechniqueConfig";
import type { ArticulationBinding } from "../Interfaces/ArticulationBinding";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { SfizzLayerChoice } from "../Interfaces/SfizzLayerChoice";

export class ReverseTechnique
{
  static baseLayer(tracks: readonly TrackPlan[], track: string, binding: ArticulationBinding | undefined): SfizzLayerChoice | null
  {
    const plan = tracks.find((candidate) => candidate.id === track);
    const path = (plan?.instrument.params as { path?: unknown } | null | undefined)?.path;

    if (plan?.instrument.kind !== SFIZZ_KIND || typeof path !== "string") {
      return null;
    }

    return binding === undefined ? { path, gainDb: 0, reverse: false } : { path: binding.path, gainDb: binding.gainDb, reverse: false };
  }

  static reversed(note: NoteEvent, binding: ArticulationBinding | undefined, score: Score, track: string): boolean
  {
    if (note.technique !== null && note.technique !== undefined) {
      return note.technique === REVERSE_TECHNIQUE;
    }

    const trackArticulation = binding?.trackArticulation ?? score.tracks.find((candidate) => candidate.name === track)?.articulation ?? null;

    return trackArticulation === REVERSE_TECHNIQUE;
  }

  static report(track: string, reported: Set<string>, warnings: RenderPlanWarning[]): void
  {
    if (reported.has(`${track}:${REVERSE_TECHNIQUE}`)) {
      return;
    }

    reported.add(`${track}:${REVERSE_TECHNIQUE}`);

    warnings.push({
      kind: "articulation",
      track,
      requested: REVERSE_TECHNIQUE,
      resolved: "",
      reason: "unknown-articulation",
      message: `track \`${track}\`: \`reverse\` needs a sampled instrument (a pack or library recording); those notes play forwards.`,
    });
  }
}
