import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import type { SoundSubstitutionReason } from "@/Application/Audio/Interfaces/SoundSubstitution";

export class TrackSoundWarnings
{
  private static readonly REASONS: ReadonlySet<SoundSubstitutionReason> = new Set(["missing-pack", "missing-user-library", "missing-plugin", "not-shipped", "unknown"]);

  static of(warnings: readonly RenderPlanWarning[]): ReadonlyMap<string, RenderPlanWarning>
  {
    const byTrack = new Map<string, RenderPlanWarning>();

    for (const warning of warnings) {
      if (TrackSoundWarnings.REASONS.has(warning.reason) && !byTrack.has(warning.track)) {
        byTrack.set(warning.track, warning);
      }
    }

    return byTrack;
  }
}
