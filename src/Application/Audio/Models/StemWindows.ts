import { PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";
import { STEM_NOTE_WEIGHT_MAX_SECONDS, STEM_WINDOW_CANDIDATES, STEM_WINDOW_SECONDS, STEM_WINDOW_STEP_SECONDS } from "@/Application/Audio/Config/AutoMixConfig";
import type { NoteActivity } from "@/Application/Audio/Interfaces/NoteActivity";
import type { ClipParams } from "@/Application/Audio/Types/ClipParams";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";
import type { VinylParams } from "@/Application/Audio/Types/VinylParams";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";

export class StemWindows
{
  static activity(performed: PerformedScore, framesAt: (tick: number) => number): ReadonlyMap<string, readonly NoteActivity[]>
  {
    const byTrack = new Map<string, NoteActivity[]>();

    for (const event of performed.events) {
      if (event.kind !== "note") {
        continue;
      }

      const velocity = Math.max(0, Math.min(1, event.velocity / 127));
      const notes = byTrack.get(event.source.track) ?? [];

      notes.push({ fromFrame: framesAt(event.onsetTick), toFrame: framesAt(event.onsetTick + event.durationTicks), weight: velocity * velocity });
      byTrack.set(event.source.track, notes);
    }

    return byTrack;
  }

  static withClips(activity: ReadonlyMap<string, readonly NoteActivity[]>, tracks: readonly TrackPlan[]): ReadonlyMap<string, readonly NoteActivity[]>
  {
    const merged = new Map(activity);

    for (const track of tracks) {
      if (track.instrument.kind === "vinyl") {
        const gestures = (track.instrument.params as VinylParams).cues.map((cue) => ({ fromFrame: cue.frame, toFrame: cue.frame + PLAN_SAMPLE_RATE / 4, weight: 1 }));

        merged.set(track.id, [...(merged.get(track.id) ?? []), ...gestures]);
        continue;
      }

      if (track.instrument.kind !== "clip") {
        continue;
      }

      const regions = (track.instrument.params as ClipParams).regions;

      const seconds = regions.flatMap((region) =>
        Array.from({ length: Math.ceil(region.lengthFrames / PLAN_SAMPLE_RATE) }, (_, second) => {
          const fromFrame = region.atFrame + second * PLAN_SAMPLE_RATE;

          return { fromFrame, toFrame: Math.min(region.atFrame + region.lengthFrames, fromFrame + PLAN_SAMPLE_RATE), weight: 1 };
        })
      );

      merged.set(track.id, [...(merged.get(track.id) ?? []), ...seconds]);
    }

    return merged;
  }

  static candidates(notes: readonly NoteActivity[], durationFrames: number): { fromFrame: number; toFrame: number }[]
  {
    if (notes.length === 0) {
      return [];
    }

    const second = PLAN_SAMPLE_RATE;
    const energy = StemWindows.energyPerSecond(notes, Math.max(1, Math.ceil(durationFrames / second)));
    const length = Math.min(STEM_WINDOW_SECONDS, Math.max(1, energy.length));
    const scored: { start: number; score: number }[] = [];

    for (let start = 0; start + length <= Math.max(length, energy.length); start += STEM_WINDOW_STEP_SECONDS) {
      scored.push({ start, score: energy.slice(start, start + length).reduce((sum, value) => sum + value, 0) });
    }

    scored.sort((left, right) => right.score - left.score || left.start - right.start);

    const picked: number[] = [];

    for (const candidate of scored) {
      const apart = picked.every((start) => Math.abs(start - candidate.start) >= length / 2);

      if (candidate.score > 0 && apart) {
        picked.push(candidate.start);
      }

      if (picked.length === STEM_WINDOW_CANDIDATES) {
        break;
      }
    }

    return (picked.length === 0 ? [0] : picked).map((start) => ({ fromFrame: start * second, toFrame: (start + length) * second }));
  }

  private static energyPerSecond(notes: readonly NoteActivity[], seconds: number): number[]
  {
    const energy = new Array<number>(seconds).fill(0);
    const second = PLAN_SAMPLE_RATE;

    for (const note of notes) {
      const end = Math.min(note.toFrame, note.fromFrame + STEM_NOTE_WEIGHT_MAX_SECONDS * second);

      for (let bin = Math.floor(note.fromFrame / second); bin < Math.min(seconds, Math.ceil(end / second)); bin += 1) {
        const overlap = Math.min(end, (bin + 1) * second) - Math.max(note.fromFrame, bin * second);

        energy[bin] = (energy[bin] ?? 0) + note.weight * Math.max(overlap, second / 20) / second;
      }
    }

    return energy;
  }
}
