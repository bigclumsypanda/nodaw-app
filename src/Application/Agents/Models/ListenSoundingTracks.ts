import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

export class ListenSoundingTracks
{
  static of(plan: RenderPlan, fromFrame: number, toFrame: number): Set<string>
  {
    const started = new Map<number, number>();
    const tracks = new Set<string>();

    for (const event of plan.events) {
      const kind = event.kind;

      if (kind.kind === "noteOn") {
        started.set(kind.id, event.frame);

        if (event.frame >= fromFrame && event.frame < toFrame) {
          tracks.add(kind.track);
        }
      } else if (kind.kind === "noteOff" && event.frame > fromFrame && (started.get(kind.id) ?? fromFrame) < fromFrame) {
        tracks.add(kind.track);
      }
    }

    return tracks;
  }
}
