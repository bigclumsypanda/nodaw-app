import type { PlacedNote } from "@/Application/Audio/Interfaces/PlacedNote";
import type { PluginSwitchOutput } from "@/Application/Audio/Interfaces/PluginSwitchOutput";
import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";

import { PlanHashing } from "./PlanHashing";

export class PluginSwitchEvents
{
  static build(note: PlacedNote, frame: number, outputs: readonly PluginSwitchOutput[], usedNoteIds: Set<number>): { readonly events: PlanEvent[]; readonly holdOffs: PlanEvent[] }
  {
    const track = note.event.source.track;
    const holdOffs: PlanEvent[] = [];
    const midi = (at: number, status: number, data1: number, data2: number): PlanEvent => ({ frame: at, kind: { kind: "midi", track, status, data1, data2 } });

    const events = outputs.flatMap((output, index): PlanEvent[] => {
      if (output.type === "program") {
        return [midi(frame, 0xc0 | output.channel, output.program, 0)];
      }

      if (output.type === "cc" && output.channel !== 0) {
        return [midi(frame, 0xb0 | output.channel, output.controller, output.value)];
      }

      if (output.type === "cc") {
        return [{ frame, kind: { kind: "control", track, controller: output.controller, value: output.value } }];
      }

      let on = midi(frame, 0x90 | output.channel, output.key, output.velocity);
      let off = midi(frame + 1, 0x80 | output.channel, output.key, 0);

      if (output.channel === 0) {
        const id = PlanHashing.noteId(`${note.event.id}:keyswitch:${index}`, usedNoteIds);

        on = { frame, kind: { kind: "noteOn", track, id, pitch: output.key, velocity: output.velocity, articulation: null, glide: false } };
        off = { frame: frame + 1, kind: { kind: "noteOff", track, id, pitch: output.key } };
      }

      if (output.hold) {
        off.frame = Math.max(frame + 1, note.offFrame);
        holdOffs.push(off);
      }

      return [on, off];
    });

    return { events, holdOffs };
  }
}
