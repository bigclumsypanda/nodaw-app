import type { Articulation } from "@/Application/Audio/Types/Articulation";
import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { HashLane } from "./HashLane";

export class PlanHashing
{
  static stringHash(value: string): number
  {
    let hash = 0x811c9dc5;

    for (let index = 0; index < value.length; index += 1) {
      hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
    }

    return hash >>> 0;
  }

  static noteId(stableId: string, used: Set<number>): number
  {
    let id = PlanHashing.stringHash(stableId);

    while (used.has(id)) {
      id = (id + 0x9e3779b1) >>> 0;
    }

    used.add(id);

    return id;
  }

  static planHash(plan: RenderPlan): string
  {
    const first = new HashLane(0x811c9dc5);
    const second = new HashLane(0x811c9dc5 ^ 0x5bd1e995);

    first.number(plan.version);
    first.number(plan.gen);
    first.number(plan.sampleRate);
    first.number(plan.durationFrames);
    first.string(plan.engine);
    first.string(plan.tempoMap.bpm.toString());
    first.number(plan.master.gainDb);
    first.string(JSON.stringify(plan.master.inserts));

    for (const track of plan.tracks) {
      first.string(track.id);
      first.string(track.instrument.kind);
      first.number(track.instrument.gainDb);
      first.number(track.gainDb);
      first.number(track.pan);
      first.number(track.mute ? 1 : 0);
      first.number(track.solo ? 1 : 0);
      first.string(track.bus);
      first.string(JSON.stringify(track.instrument.params));
      first.string(JSON.stringify(track.sends));
      first.string(JSON.stringify(track.inserts));
    }

    for (const bus of plan.buses) {
      first.string(bus.id);
      first.number(bus.gainDb);
      first.number(bus.pan);
      first.number(bus.mute ? 1 : 0);
      first.string(bus.output);
      first.string(JSON.stringify(bus.inserts));
    }

    first.string(JSON.stringify(plan.automation));

    for (const event of plan.events) {
      first.number(event.frame % 4_294_967_296);
      first.number(Math.floor(event.frame / 4_294_967_296));
      PlanHashing.hashEvent(first, second, event);
    }

    return `${first.hex()}${second.hex()}`;
  }

  private static articulationKey(articulation: Articulation | null): string
  {
    if (articulation === null) {
      return "";
    }

    if (typeof articulation === "string") {
      return articulation;
    }

    return "custom" in articulation ? `custom:${articulation.custom}` : `reversed:${articulation.reversed.layer}:${articulation.reversed.alignFrames}`;
  }

  private static hashEvent(first: HashLane, second: HashLane, event: PlanEvent): void
  {
    const kind = event.kind;

    first.string(kind.track);
    second.string(kind.track);
    first.number({ noteOn: 1, noteOff: 2, control: 3, pitchBend: 4, midi: 5 }[kind.kind]);

    switch (kind.kind) {
      case "noteOn": {
        first.number(kind.id % 4_294_967_296);
        first.number(kind.pitch);
        first.number(kind.velocity);
        second.string(PlanHashing.articulationKey(kind.articulation));
        second.number(kind.glide ? 1 : 0);
        break;
      }

      case "noteOff": {
        first.number(kind.id % 4_294_967_296);
        first.number(kind.pitch);
        break;
      }

      case "control": {
        first.number(kind.controller);
        first.number(kind.value);
        break;
      }

      case "pitchBend": {
        second.number(Math.round(kind.semitones * 1_000));
        break;
      }

      case "midi": {
        first.number(kind.status);
        first.number(kind.data1);
        first.number(kind.data2);
        break;
      }
    }
  }
}
