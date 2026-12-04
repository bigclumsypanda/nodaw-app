import type { EventWindow } from "@/Application/Audio/Interfaces/EventWindow";
import type { Articulation } from "@/Application/Audio/Types/Articulation";
import type { PlanDiff } from "@/Application/Audio/Types/PlanDiff";
import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";

import { InsertParamsDiffer } from "./InsertParamsDiffer";

export class RenderPlanDiffer
{
  private static readonly RANGE_SHARE = 0.5;
  private static readonly MIN_FULL_REPLACEMENT = 512;

  static diff(previous: RenderPlan | null, next: RenderPlan): readonly PlanDiff[]
  {
    if (previous === null || RenderPlanDiffer.structuralKey(previous) !== RenderPlanDiffer.structuralKey(next)) {
      return [{ kind: "replacePlan", plan: next }];
    }

    const diffs: PlanDiff[] = [];
    const window = RenderPlanDiffer.eventWindow(previous.events, next.events);

    if (window !== null) {
      const smallEnough = window.events.length <= Math.max(RenderPlanDiffer.MIN_FULL_REPLACEMENT, Math.floor(next.events.length * RenderPlanDiffer.RANGE_SHARE));

      if (smallEnough) {
        diffs.push({ kind: "setEventsRange", fromFrame: window.fromFrame, toFrame: window.toFrame, events: window.events });
      } else {
        diffs.push({ kind: "setEvents", events: next.events });
      }
    }

    if (previous.durationFrames !== next.durationFrames || JSON.stringify(previous.tempoMap) !== JSON.stringify(next.tempoMap)) {
      diffs.push({ kind: "setTimeline", durationFrames: next.durationFrames, tempoMap: next.tempoMap });
    }

    for (let index = 0; index < next.tracks.length; index += 1) {
      const before = previous.tracks[index];
      const after = next.tracks[index];

      if (before === undefined || after === undefined) {
        continue;
      }

      const patch = RenderPlanDiffer.trackPatch(before, after);

      if (patch !== null) {
        diffs.push({ kind: "setTrackParams", id: after.id, ...patch });
      }
    }

    if (JSON.stringify(previous.automation) !== JSON.stringify(next.automation)) {
      diffs.push({ kind: "setAutomation", lanes: next.automation });
    }

    const updates = InsertParamsDiffer.updates(previous, next);

    if (updates.length > 0) {
      diffs.push({ kind: "setInsertParams", updates });
    }

    return diffs;
  }

  static structural(previous: RenderPlan, next: RenderPlan): boolean
  {
    return RenderPlanDiffer.structuralKey(previous) !== RenderPlanDiffer.structuralKey(next);
  }

  // Groups by frame so the engine's frame-range splice never cuts a same-frame group.
  static eventWindow(previous: readonly PlanEvent[], next: readonly PlanEvent[]): EventWindow | null
  {
    const prevGroups = RenderPlanDiffer.groups(previous);
    const nextGroups = RenderPlanDiffer.groups(next);
    let start = 0;

    while (start < prevGroups.length && start < nextGroups.length) {
      const before = prevGroups[start];
      const after = nextGroups[start];

      if (before === undefined || after === undefined || !RenderPlanDiffer.sameGroup(before, after)) {
        break;
      }

      start += 1;
    }

    if (start === prevGroups.length && start === nextGroups.length) {
      return null;
    }

    let endPrev = prevGroups.length;
    let endNext = nextGroups.length;

    while (endPrev > start && endNext > start) {
      const before = prevGroups[endPrev - 1];
      const after = nextGroups[endNext - 1];

      if (before === undefined || after === undefined || !RenderPlanDiffer.sameGroup(before, after)) {
        break;
      }

      endPrev -= 1;
      endNext -= 1;
    }

    const firstFrames = [prevGroups[start]?.frame, nextGroups[start]?.frame].filter((frame): frame is number => frame !== undefined);
    const lastFrames = [prevGroups[endPrev - 1]?.frame, nextGroups[endNext - 1]?.frame].filter((frame): frame is number => frame !== undefined);
    const fromFrame = Math.min(...firstFrames);
    const toFrame = Math.max(...lastFrames) + 1;
    const events = next.filter((event) => event.frame >= fromFrame && event.frame < toFrame);

    return { fromFrame, toFrame, events };
  }

  private static groups(events: readonly PlanEvent[]): Array<{ frame: number; events: readonly PlanEvent[] }>
  {
    const groups: Array<{ frame: number; events: readonly PlanEvent[] }> = [];
    let index = 0;

    while (index < events.length) {
      const frame = events[index]?.frame;
      const start = index;

      while (index < events.length && events[index]?.frame === frame) {
        index += 1;
      }

      groups.push({ frame: frame ?? 0, events: events.slice(start, index) });
    }

    return groups;
  }

  private static sameGroup(left: { frame: number; events: readonly PlanEvent[] }, right: { frame: number; events: readonly PlanEvent[] }): boolean
  {
    if (left.frame !== right.frame || left.events.length !== right.events.length) {
      return false;
    }

    for (let index = 0; index < left.events.length; index += 1) {
      const before = left.events[index];
      const after = right.events[index];

      if (before === undefined || after === undefined || !RenderPlanDiffer.sameEvent(before, after)) {
        return false;
      }
    }

    return true;
  }

  private static sameEvent(left: PlanEvent, right: PlanEvent): boolean
  {
    return left.frame === right.frame && RenderPlanDiffer.sameKind(left, right);
  }

  private static sameKind(left: PlanEvent, right: PlanEvent): boolean
  {
    const before = left.kind;
    const after = right.kind;

    if (before.kind !== after.kind) {
      return false;
    }

    switch (before.kind) {
      case "noteOn": {
        return after.kind === "noteOn"
          && before.track === after.track
          && before.id === after.id
          && before.pitch === after.pitch
          && before.velocity === after.velocity
          && RenderPlanDiffer.sameArticulation(before.articulation, after.articulation)
          && before.glide === after.glide;
      }

      case "noteOff": {
        return after.kind === "noteOff" && before.track === after.track && before.id === after.id && before.pitch === after.pitch;
      }

      case "control": {
        return after.kind === "control"
          && before.track === after.track
          && before.controller === after.controller
          && before.value === after.value;
      }

      case "pitchBend": {
        return after.kind === "pitchBend" && before.track === after.track && before.semitones === after.semitones;
      }

      case "midi": {
        return after.kind === "midi" && before.track === after.track && before.status === after.status && before.data1 === after.data1 && before.data2 === after.data2;
      }
    }
  }

  private static sameArticulation(left: Articulation | null, right: Articulation | null): boolean
  {
    if (typeof left === "object" && left !== null && typeof right === "object" && right !== null) {
      return JSON.stringify(left) === JSON.stringify(right);
    }

    return left === right;
  }

  private static trackPatch(before: TrackPlan, after: TrackPlan): { gainDb: number | null; pan: number | null; mute: boolean | null; solo: boolean | null } | null
  {
    const gainChanged = before.gainDb !== after.gainDb;
    const panChanged = before.pan !== after.pan;
    const muteChanged = before.mute !== after.mute;
    const soloChanged = before.solo !== after.solo;

    if (!gainChanged && !panChanged && !muteChanged && !soloChanged) {
      return null;
    }

    return {
      gainDb: gainChanged ? after.gainDb : null,
      pan: panChanged ? after.pan : null,
      mute: muteChanged ? after.mute : null,
      solo: soloChanged ? after.solo : null,
    };
  }

  private static structuralKey(plan: RenderPlan): string
  {
    return JSON.stringify({
      version: plan.version,
      engine: plan.engine,
      gen: plan.gen,
      sampleRate: plan.sampleRate,
      tracks: plan.tracks.map((track) => ({ id: track.id, instrument: track.instrument, bus: track.bus, sends: track.sends, inserts: InsertParamsDiffer.kinds(track.inserts) })),
      buses: plan.buses.map((bus) => ({ ...bus, inserts: InsertParamsDiffer.kinds(bus.inserts) })),
      master: { ...plan.master, inserts: InsertParamsDiffer.kinds(plan.master.inserts) },
      dependencies: plan.dependencies,
    });
  }
}
