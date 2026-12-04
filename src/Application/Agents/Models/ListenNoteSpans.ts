import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";

import type { ListenStripInput, NoteSpan } from "../Interfaces/ListenStripInput";

export class ListenNoteSpans
{
  static from(input: ListenStripInput): NoteSpan[]
  {
    const active = new Map<string, { pitch: number; from: number }>();
    const spans: NoteSpan[] = [];
    const allowed = input.tracks === null ? null : new Set(input.tracks);

    for (const event of input.plan.events as readonly PlanEvent[]) {
      const kind = event.kind;

      if (kind.kind === "noteOn") {
        if (allowed !== null && !allowed.has(kind.track)) {
          continue;
        }

        active.set(`${kind.track}:${kind.id}`, { pitch: kind.pitch, from: event.frame });
      } else if (kind.kind === "noteOff") {
        const key = `${kind.track}:${kind.id}`;
        const started = active.get(key);

        if (started === undefined) {
          continue;
        }

        active.delete(key);
        const from = Math.max(started.from, input.fromFrame);
        const to = Math.min(event.frame, input.toFrame);

        if (to > from) {
          spans.push({ track: kind.track, pitch: started.pitch, from, to });
        }
      }
    }

    for (const [key, started] of active) {
      const track = key.slice(0, key.lastIndexOf(":"));

      if (input.toFrame > Math.max(started.from, input.fromFrame)) {
        spans.push({ track, pitch: started.pitch, from: Math.max(started.from, input.fromFrame), to: input.toFrame });
      }
    }

    return spans;
  }
}
