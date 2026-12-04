import type { DependencyRef } from "@/Application/Audio/Types/DependencyRef";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ScorePluginUse } from "@/Domain/Music/Score/Models/ScorePluginUse";
import type { ProjectPluginLock } from "@/Domain/Project/Types/ProjectPluginLock";
import { AUDIO_ENGINE_VERSION, DEFAULT_INTENSITY, PLAN_SAMPLE_RATE, ROOM_BUS_ID } from "../Config/AudioPlanConfig";
import type { AutoMixTrackContext } from "../Interfaces/AutoMixTrackContext";
import type { RenderPlanCompilation } from "../Interfaces/RenderPlanCompilation";
import type { RenderPlanCompileInput } from "../Interfaces/RenderPlanCompileInput";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { TakeClipNeeds } from "../Interfaces/TakeClipNeeds";
import { AutoMaster } from "./AutoMaster";
import { AutomationLaneBuilder } from "./AutomationLaneBuilder";
import { AutoMix } from "./AutoMix";
import { DefaultMixChain } from "./DefaultMixChain";
import { DrumKitResolver } from "./DrumKitResolver";
import { MixFxChains } from "./MixFxChains";
import { PerformanceControlMapper } from "./PerformanceControlMapper";
import { PlanEventBuilder } from "./PlanEventBuilder";
import { PlanHashing } from "./PlanHashing";
import { PlayableRangeResolver } from "./PlayableRangeResolver";
import { PluginArticulationResolver } from "./PluginArticulationResolver";
import { PluginLaneLimit } from "./PluginLaneLimit";
import { RenderAheadPlanner } from "./RenderAheadPlanner";
import { SampledArticulationResolver } from "./SampledArticulationResolver";
import { SidechainCycles } from "./SidechainCycles";
import { StemWindows } from "./StemWindows";
import { TempoMapBuilder } from "./TempoMapBuilder";
import { TrackPlanBuilder } from "./TrackPlanBuilder";

export class RenderPlanCompiler
{
  static compile(input: RenderPlanCompileInput): RenderPlanCompilation
  {
    const { score } = input;
    const warnings: RenderPlanWarning[] = [];
    const content = input.content ?? null;
    const sounds = input.sounds ?? new Map<string, string>();
    const kitted = DrumKitResolver.resolve({ score, performed: input.performed, content, sounds, warnings });
    const ranged = PlayableRangeResolver.resolve({ score, performed: kitted, content, sounds, pluginSounds: input.plugins?.sounds ?? [], warnings });
    const performed = PerformanceControlMapper.resolve({ score, performed: ranged, content, sounds, pluginSounds: input.plugins?.sounds ?? [] });
    const tempo = TempoMapBuilder.build(score, performed);
    const intensity = input.intensity ?? DEFAULT_INTENSITY;
    const packRefs = new Map<string, DependencyRef>();
    const duckSource = score.tracks.find((track) => track.role === "drums")?.name ?? null;
    const contexts = new Map<string, AutoMixTrackContext>();
    const samples = input.projectSamples ?? new Set<string>();
    const pluginLocks = new Map<string, ProjectPluginLock>();
    const fingerprints = new Map<string, string>();
    const takeNeeds: TakeClipNeeds = { clips: new Map(), clean: [], analyses: new Set() };

    const sources = {
      content,
      sounds,
      samples,
      packRefs,
      duckSource,
      plugins: input.plugins ?? null,
      performed: input.performed,
      pluginLocks,
      fingerprints,
      locks: input.dependencies,
      takes: input.takes ?? null,
      framesAt: tempo.framesAt,
      takeNeeds,
    };

    const tracks = TrackPlanBuilder.build(score, intensity, warnings, sources, contexts);

    SidechainCycles.breakCycles(tracks, contexts, warnings);

    const plays = new Map([
      ...SampledArticulationResolver.resolve({ score, performed, content, sounds, tracks, warnings }),
      ...PluginArticulationResolver.resolve({ score, performed, sounds: input.plugins?.sounds ?? [], tracks, warnings }),
    ]);

    const events = PlanEventBuilder.build(score, performed, tempo.framesAt, plays);
    const roomBus = tracks.some((track) => track.sends.some((send) => send.bus === ROOM_BUS_ID));
    const mixChains = MixFxChains.compile(score, { warnings, roomBus, sources });

    const plan: RenderPlan = {
      version: 1,
      engine: input.engineVersion ?? AUDIO_ENGINE_VERSION,
      gen: performed.gen,
      sampleRate: PLAN_SAMPLE_RATE,
      durationFrames: tempo.durationFrames,
      tempoMap: tempo.map,
      tracks,
      buses: DefaultMixChain.buses(score.master, score.header.tempo, roomBus, mixChains.buses),
      master: { gainDb: 0, inserts: [] },
      events,
      automation: [],
      dependencies: RenderPlanCompiler.dependencies(input, packRefs, warnings),
      hash: "",
    };

    const activity = StemWindows.withClips(StemWindows.activity(performed, tempo.framesAt), plan.tracks);
    const sections = performed.markers.map((marker) => tempo.framesAt(marker.startTick));
    const candidates = RenderAheadPlanner.candidates(plan, contexts, sections, input.prepared ?? null);
    const prepared = RenderAheadPlanner.ready(candidates);
    const mixed = AutoMix.apply({ master: score.master, plan, performed, contexts, activity, stems: input.stems ?? null, prepared });

    const mastered = AutoMaster.apply({
      master: score.master,
      references: score.references,
      plan,
      activity,
      stems: input.stems ?? null,
      tracksPending: mixed.pending.length > 0,
      musical: [...contexts.values()].some((context) => context.role !== "fx"),
      chain: mixChains.master,
      prepared,
    });

    const fxSlots = new Map([...contexts].map(([id, context]) => [id, context.fxSlots ?? new Map<number, number>()]));

    const soundMacros = new Map([...contexts].map(([id, context]) => [id, context.soundMacros ?? null]));

    plan.automation = PluginLaneLimit.apply(AutomationLaneBuilder.build(score, performed, tempo.framesAt, plan, { fxSlots, soundMacros, mixChains: mixChains.lanes }), warnings);

    const insertCounts = new Map(plan.tracks.map((track) => [track.id, track.inserts.length]));
    const renderAhead = RenderAheadPlanner.apply(plan, candidates);

    const effectInserts = new Map(plan.tracks.map((track) => {
      const dropped = (insertCounts.get(track.id) ?? 0) - track.inserts.length;
      const slots = fxSlots.get(track.id) ?? new Map<number, number>();

      return [track.id, new Map([...slots].map(([slot, insert]) => [slot, insert - dropped]))];
    }));

    plan.hash = PlanHashing.planHash(plan);

    return {
      plan,
      warnings,
      automix: { ...mixed, pending: [...mixed.pending, ...mastered.pending], master: mastered.report },
      plugins: { locks: RenderPlanCompiler.pluginLocks(input, pluginLocks), fingerprints },
      takes: { clips: [...takeNeeds.clips].map(([key, request]) => ({ key, request })), clean: takeNeeds.clean, analyses: [...takeNeeds.analyses] },
      renderAhead,
      effectInserts,
    };
  }

  private static pluginLocks(input: RenderPlanCompileInput, played: ReadonlyMap<string, ProjectPluginLock>): ProjectPluginLock[]
  {
    const used = new Set(ScorePluginUse.pluginIds(input.score));
    const kept = (input.plugins?.locks ?? []).filter((lock) => used.has(lock.id) && !played.has(lock.id));

    return [...kept, ...played.values()].sort((left, right) => left.id.localeCompare(right.id));
  }

  private static dependencies(input: RenderPlanCompileInput, packRefs: Map<string, DependencyRef>, warnings: RenderPlanWarning[]): DependencyRef[]
  {
    const refs: DependencyRef[] = [];

    for (const locked of input.dependencies) {
      const installed = packRefs.get(locked.id);

      if (installed === undefined) {
        refs.push({ id: locked.id, version: locked.version, hash: locked.hash });

        continue;
      }

      if (installed.hash !== locked.hash) {
        warnings.push({
          kind: "pack",
          track: "",
          requested: locked.id,
          resolved: installed.version,
          reason: "pack-changed",
          message: `Pack ${locked.id} ${
            locked.version === installed.version ? "was rebuilt" : `was updated (${locked.version} → ${installed.version})`
          } since this project was saved; the song plays the installed pack and the project keeps it with the next edit.`,
        });
      }
    }

    return [...refs, ...packRefs.values()];
  }
}
