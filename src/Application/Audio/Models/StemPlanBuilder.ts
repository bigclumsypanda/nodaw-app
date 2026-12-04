import { MIX_STEM_WINDOWS } from "@/Application/Audio/Config/AutoMixConfig";
import type { AutoMixTrackContext } from "@/Application/Audio/Interfaces/AutoMixTrackContext";
import type { NoteActivity } from "@/Application/Audio/Interfaces/NoteActivity";
import type { PreparedStem } from "@/Application/Audio/Interfaces/PreparedStem";
import type { StemMeasurementLookup } from "@/Application/Audio/Interfaces/StemMeasurementLookup";
import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";
import type { StemAnalysisItem, StemWindow } from "@/Application/Ports/Interfaces/AnalysisPort";

import { PlanHashing } from "./PlanHashing";
import { PlanNoteIds } from "./PlanNoteIds";
import { RenderAheadPlanner } from "./RenderAheadPlanner";
import { StemWindows } from "./StemWindows";

export class StemPlanBuilder
{
  static stem(plan: RenderPlan, track: TrackPlan, context: AutoMixTrackContext, notes: readonly NoteActivity[]): StemAnalysisItem | null
  {
    const inserts = StemPlanBuilder.alone(track.inserts.slice(0, context.instrumentInserts));

    return StemPlanBuilder.single(plan, { ...track, inserts }, plan.events.filter((event) => event.kind.track === track.id), notes);
  }

  static prepared(plan: RenderPlan, track: TrackPlan, context: AutoMixTrackContext, notes: readonly NoteActivity[], prepared: PreparedStem): StemAnalysisItem | null
  {
    const inserts = StemPlanBuilder.alone(track.inserts.slice(prepared.chain, context.instrumentInserts));

    return StemPlanBuilder.single(plan, { ...RenderAheadPlanner.playing(track, prepared.chain, prepared.path), inserts }, [], notes);
  }

  private static single(plan: RenderPlan, track: TrackPlan, events: RenderPlan["events"], notes: readonly NoteActivity[]): StemAnalysisItem | null
  {
    const windows = StemWindows.candidates(notes, plan.durationFrames);

    if (windows.length === 0) {
      return null;
    }

    const stemPlan: RenderPlan = {
      ...plan,
      tracks: [{ ...track, gainDb: 0, pan: 0, mute: false, solo: false, bus: "master", sends: [] }],
      buses: [],
      master: { gainDb: 0, inserts: [] },
      events,
      automation: [],
      hash: "",
    };

    stemPlan.hash = PlanHashing.planHash({ ...stemPlan, events: PlanNoteIds.canonical(events) });

    return { key: StemPlanBuilder.key(stemPlan, windows), identity: track.id, plan: stemPlan, windows };
  }

  static choose(plain: StemAnalysisItem | null, prepared: () => StemAnalysisItem | null, stems: StemMeasurementLookup, identity: string): StemAnalysisItem | null
  {
    if (plain === null || stems.find(plain.key, identity)?.fresh === true || stems.failure(plain.key) !== null) {
      return plain;
    }

    const item = prepared();

    return item === null ? plain : { ...item, key: plain.key };
  }

  private static alone(inserts: readonly InsertPlan[]): InsertPlan[]
  {
    return inserts.map((insert) => {
      const params = insert.params as { sidechain?: unknown } | null;

      return typeof params?.sidechain === "string" ? { ...insert, params: { ...params, sidechain: null } } : insert;
    });
  }

  static mix(plan: RenderPlan, identity: string, masterInserts: InsertPlan[], notes: readonly NoteActivity[], prepared: ReadonlyMap<string, PreparedStem> = new Map()): StemAnalysisItem | null
  {
    const windows = StemWindows.candidates(notes, plan.durationFrames).slice(0, MIX_STEM_WINDOWS);

    if (windows.length === 0) {
      return null;
    }

    const tracks = plan.tracks.map((track) => {
      const stem = prepared.get(track.id);

      return stem === undefined ? track : RenderAheadPlanner.playing(track, stem.chain, stem.path);
    });

    const stemPlan: RenderPlan = { ...plan, tracks, master: { gainDb: 0, inserts: masterInserts }, hash: "" };
    const events = PlanNoteIds.canonical(plan.events);

    stemPlan.hash = PlanHashing.planHash({ ...stemPlan, events });

    const heard = PlanHashing.planHash({ ...stemPlan, tracks: plan.tracks, events });
    const packs = stemPlan.dependencies.map((dependency) => dependency.hash).join(",");
    const extra = PlanHashing.stringHash(`${identity}:${JSON.stringify(windows)}:${JSON.stringify(stemPlan.master.inserts)}:${JSON.stringify(stemPlan.tempoMap.changes)}:${packs}`);

    return { key: `${heard}-${extra.toString(16).padStart(8, "0")}`, identity, plan: stemPlan, windows };
  }

  private static key(stemPlan: RenderPlan, windows: readonly StemWindow[]): string
  {
    const instrument = JSON.stringify(stemPlan.tracks[0]?.instrument.params ?? null);
    const packs = stemPlan.dependencies.filter((dependency) => instrument.includes(dependency.id)).map((dependency) => dependency.hash);
    const extra = PlanHashing.stringHash(`${JSON.stringify(windows)}:${JSON.stringify(stemPlan.tempoMap.changes)}:${packs.join(",")}`);

    return `${stemPlan.hash}-${extra.toString(16).padStart(8, "0")}`;
  }
}
