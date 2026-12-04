import { Sha256Hex } from "@/Shared/Lib/Models/Sha256Hex";

import {
  RENDER_AHEAD_AUDIO_KINDS,
  RENDER_AHEAD_DRUM_PRE_ROLL_FRAMES,
  RENDER_AHEAD_FORMAT,
  RENDER_AHEAD_HEAVY_INSERTS,
  RENDER_AHEAD_HEAVY_KINDS,
  RENDER_AHEAD_JOIN_FRAMES,
  RENDER_AHEAD_LATENCY_MARGIN_FRAMES,
  RENDER_AHEAD_PRE_ROLL_FRAMES,
} from "../Config/RenderAheadConfig";
import type { AutoMixTrackContext } from "../Interfaces/AutoMixTrackContext";
import type { PreparedStem } from "../Interfaces/PreparedStem";
import type { PreparedTrackLookup } from "../Interfaces/PreparedTrackLookup";
import type { RenderAheadCandidate } from "../Interfaces/RenderAheadCandidate";
import type { RenderAheadReport } from "../Interfaces/RenderAheadReport";
import type { RenderAheadTrack } from "../Interfaces/RenderAheadTrack";
import type { PlanEvent } from "../Types/PlanEvent";
import type { PlanEventKind } from "../Types/PlanEventKind";
import type { RenderPlan } from "../Types/RenderPlan";
import type { TrackPlan } from "../Types/TrackPlan";
import { PlanHashing } from "./PlanHashing";
import { PlanNoteIds } from "./PlanNoteIds";
import { RenderAheadSections } from "./RenderAheadSections";
import { RenderAheadState } from "./RenderAheadState";

export class RenderAheadPlanner
{
  static candidates(plan: RenderPlan, contexts: ReadonlyMap<string, AutoMixTrackContext>, boundaries: readonly number[], lookup: PreparedTrackLookup | null): Map<string, RenderAheadCandidate>
  {
    const candidates = new Map<string, RenderAheadCandidate>();

    if (lookup === null || lookup.mode === "off" || plan.durationFrames < 2 * RENDER_AHEAD_JOIN_FRAMES) {
      return candidates;
    }

    for (const track of plan.tracks) {
      const context = contexts.get(track.id);
      const chain = RenderAheadPlanner.chain(plan, track, context, lookup);

      if (chain === null) {
        continue;
      }

      const events = plan.events.filter((event) => event.kind.track === track.id);
      const struck = context?.role === "drums";
      const sections = RenderAheadSections.cut(boundaries, events, plan.durationFrames, struck);
      const preRoll = struck ? RENDER_AHEAD_DRUM_PRE_ROLL_FRAMES : RENDER_AHEAD_PRE_ROLL_FRAMES;
      const prepare = RenderAheadPlanner.track(plan, { track, events }, chain, sections, preRoll);

      const path = lookup.find(prepare.request.key);

      candidates.set(track.id, { ...prepare, path, waiting: path === null && lookup.waiting?.(track.id) === true });
    }

    return candidates;
  }

  static ready(candidates: ReadonlyMap<string, RenderAheadCandidate>): Map<string, PreparedStem>
  {
    return new Map([...candidates].flatMap(([track, candidate]) => (candidate.path === null ? [] : [[track, { chain: candidate.chain, path: candidate.path }]])));
  }

  static apply(plan: RenderPlan, candidates: ReadonlyMap<string, RenderAheadCandidate>): RenderAheadReport
  {
    const tracks: RenderAheadTrack[] = [];
    const prepared: string[] = [];

    for (const [index, track] of plan.tracks.entries()) {
      const candidate = candidates.get(track.id);

      if (candidate === undefined || RenderAheadPlanner.automated(plan, track.id, candidate.chain)) {
        continue;
      }

      const { path, waiting, ...prepare } = candidate;

      tracks.push(prepare);

      if (path !== null || waiting) {
        plan.tracks[index] = path === null ? RenderAheadPlanner.silent(track, candidate.chain) : RenderAheadPlanner.playing(track, candidate.chain, path);
        plan.automation = plan.automation.map((lane) => RenderAheadPlanner.shiftLane(lane, track.id, candidate.chain));
      }

      if (path !== null) {
        prepared.push(track.id);
      }
    }

    return { tracks, prepared };
  }

  private static chain(plan: RenderPlan, track: TrackPlan, context: AutoMixTrackContext | undefined, lookup: PreparedTrackLookup): number | null
  {
    if (context === undefined || RENDER_AHEAD_AUDIO_KINDS.has(track.instrument.kind) || lookup.live(track.id)) {
      return null;
    }

    const chain = Math.max(0, context.instrumentInserts - (context.fxInserts ?? 0));
    const inserts = track.inserts.slice(0, chain);
    const heavy = RENDER_AHEAD_HEAVY_KINDS.has(track.instrument.kind) || inserts.some((insert) => RENDER_AHEAD_HEAVY_INSERTS.has(insert.kind));
    const keyed = inserts.some((insert) => typeof (insert.params as { sidechain?: unknown } | null)?.sidechain === "string");
    const plays = plan.events.some((event) => event.kind.kind === "noteOn" && event.kind.track === track.id);

    if ((lookup.mode === "auto" && !heavy) || keyed || !plays) {
      return null;
    }

    return chain;
  }

  private static automated(plan: RenderPlan, track: string, chain: number): boolean
  {
    return plan.automation.some((lane) =>
      lane.scope === undefined && lane.track === track && (lane.target === "filterCutoffHz" || (typeof lane.target === "object" && "insert" in lane.target && lane.target.insert.slot < chain))
    );
  }

  private static track(
    plan: RenderPlan,
    { track, events }: { readonly track: TrackPlan; readonly events: PlanEvent[] },
    chain: number,
    sections: readonly { readonly from: number; readonly to: number }[],
    preRoll: number,
  ): RenderAheadTrack
  {
    const stemPlan: RenderPlan = {
      ...plan,
      tracks: [{ ...track, gainDb: 0, pan: 0, mute: false, solo: false, bus: "master", sends: [], inserts: track.inserts.slice(0, chain) }],
      buses: [],
      master: { gainDb: 0, inserts: [] },
      events,
      automation: [],
      hash: "",
    };

    stemPlan.hash = PlanHashing.planHash(stemPlan);

    const header = `${RenderAheadPlanner.header(stemPlan)}|${preRoll}`;
    const keys = RenderAheadPlanner.sectionKeys(header, events, sections, preRoll);
    const regions = sections.map((section, index) => ({ key: keys[index] ?? "", fromFrame: section.from, toFrame: section.to }));
    const key = Sha256Hex.text(`${header}|${plan.durationFrames}|${keys.join(",")}`);
    const weight = (RENDER_AHEAD_HEAVY_KINDS.has(track.instrument.kind) ? 2 : 1) * events.length;

    return { track: track.id, chain, weight, request: { key, plan: stemPlan, regions, preRollFrames: preRoll } };
  }

  private static header(stemPlan: RenderPlan): string
  {
    const track = stemPlan.tracks[0];
    const { node: _node, ...params } = (track?.instrument.params ?? {}) as Record<string, unknown>;
    const instrument = JSON.stringify({ ...track?.instrument, params });
    const packs = stemPlan.dependencies.filter((dependency) => instrument.includes(dependency.id)).map((dependency) => `${dependency.id}@${dependency.hash}`);

    return JSON.stringify([RENDER_AHEAD_FORMAT, stemPlan.engine, stemPlan.sampleRate, instrument, track?.inserts ?? [], stemPlan.tempoMap, packs]);
  }

  private static sectionKeys(header: string, events: readonly PlanEvent[], sections: readonly { readonly from: number; readonly to: number }[], preRoll: number): string[]
  {
    const state = new RenderAheadState();
    const last = sections.length - 1;
    let next = 0;

    return sections.map((section, index) => {
      const start = Math.max(0, section.from - preRoll - RENDER_AHEAD_LATENCY_MARGIN_FRAMES);
      const end = index === last ? Number.POSITIVE_INFINITY : section.to + RENDER_AHEAD_JOIN_FRAMES;

      for (; next < events.length && (events[next]?.frame ?? 0) < start; next += 1) {
        state.take(events[next] as PlanEvent);
      }

      const ids = new PlanNoteIds();
      const held = state.describe((kind) => RenderAheadPlanner.event(kind, ids));
      const window: string[] = [];

      for (let at = next; at < events.length && (events[at]?.frame ?? 0) < end; at += 1) {
        const event = events[at] as PlanEvent;

        window.push(`${event.frame}:${RenderAheadPlanner.event(event.kind, ids)}`);
      }

      return Sha256Hex.text(`${header}|${section.from}|${section.to}|${index === last}|${held}|${window.join(";")}`);
    });
  }

  static event(kind: PlanEventKind, ids: PlanNoteIds): string
  {
    switch (kind.kind) {
      case "noteOn":
        return `n${ids.of(kind.id)},${kind.pitch},${kind.velocity},${JSON.stringify(kind.articulation)},${kind.glide}`;
      case "noteOff":
        return `o${ids.of(kind.id)},${kind.pitch}`;
      case "control":
        return `c${kind.controller},${kind.value}`;
      case "pitchBend":
        return `b${kind.semitones}`;
      case "midi":
        return `m${kind.status},${kind.data1},${kind.data2}`;
    }
  }

  private static silent(track: TrackPlan, chain: number): TrackPlan
  {
    return { ...track, instrument: { kind: "clip", gainDb: 0, params: { regions: [] } }, inserts: track.inserts.slice(chain) };
  }

  static playing(track: TrackPlan, chain: number, path: string): TrackPlan
  {
    return { ...track, instrument: { kind: "stem", gainDb: 0, params: { path } }, inserts: track.inserts.slice(chain) };
  }

  private static shiftLane(lane: RenderPlan["automation"][number], track: string, chain: number): RenderPlan["automation"][number]
  {
    const target = lane.target;

    if (lane.scope !== undefined || lane.track !== track || typeof target !== "object") {
      return lane;
    }

    if ("insert" in target) {
      return { ...lane, target: { insert: { ...target.insert, slot: target.insert.slot - chain } } };
    }

    return lane;
  }
}
