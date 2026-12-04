import { AUTOMIX_PROFILES, DEFAULT_AUTOMIX_PROFILE } from "@/Application/Audio/Config/AutoMixConfig";
import { ROLE_CHANNEL_CHAIN } from "@/Application/Audio/Config/DefaultMixChainConfig";
import type { AutoMixDecision } from "@/Application/Audio/Interfaces/AutoMixDecision";
import type { AutoMixDraft } from "@/Application/Audio/Interfaces/AutoMixDraft";
import type { AutoMixInput } from "@/Application/Audio/Interfaces/AutoMixInput";
import type { AutoMixProfile } from "@/Application/Audio/Interfaces/AutoMixProfile";
import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import type { AutoMixStem } from "@/Application/Audio/Interfaces/AutoMixStem";
import type { AutoMixTrackContext } from "@/Application/Audio/Interfaces/AutoMixTrackContext";
import type { AutoMixTrackState } from "@/Application/Audio/Interfaces/AutoMixTrackState";
import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";
import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";

import { AutoMixChannel } from "./AutoMixChannel";
import { AutoMixLevels } from "./AutoMixLevels";
import { AutoMixMaskingCleanup } from "./AutoMixMaskingCleanup";
import { AutoMixPanPlan } from "./AutoMixPanPlan";
import { StemPlanBuilder } from "./StemPlanBuilder";

export class AutoMix
{
  static apply(input: AutoMixInput): Omit<AutoMixReport, "master">
  {
    const profileId = AutoMix.profileId(input.master["profile"]);

    if (input.master["automix"] === "off") {
      return { enabled: false, profile: profileId, pending: [], tracks: [], residualMasking: [] };
    }

    const profile = AUTOMIX_PROFILES[profileId] ?? AUTOMIX_PROFILES[DEFAULT_AUTOMIX_PROFILE]!;
    const lowest = AutoMix.lowestNotes(input.performed);
    const sharedLowEnd = [...input.contexts.values()].some((context) => context.role === "bass" || context.role === "drums");
    const pans = AutoMixPanPlan.plan(input.contexts);
    const roleTracks = AutoMix.roleTracks(input);
    const pending: StemAnalysisItem[] = [];
    const drafts: AutoMixDraft[] = [];

    for (const track of input.plan.tracks) {
      const context = input.contexts.get(track.id);

      if (context === undefined) {
        continue;
      }

      const measured = AutoMix.measurement(input, track, context, pending);
      const decision = AutoMix.decide({ track, context, profile, metrics: measured.metrics, state: measured.state, roleTracks: roleTracks.get(context.mixRole) ?? 1 });
      const hpfHz = context.autoOff || context.optedOut.has("hpf") ? null : AutoMixChannel.hpfHz(context.role, lowest.get(track.id) ?? null, sharedLowEnd);

      drafts.push({ track, context, metrics: measured.metrics, decision: { ...decision, hpfHz, pan: pans.get(track.id) ?? null } });
    }

    const masking = AutoMixMaskingCleanup.clean(AutoMix.stems(drafts));
    const tracks = drafts.map(({ track, context, decision }) => AutoMix.commit(track, context, { ...decision, cuts: masking.cuts.get(track.id) ?? [] }));

    return { enabled: true, profile: profileId, pending, tracks, residualMasking: masking.residual };
  }

  private static stems(drafts: readonly AutoMixDraft[]): AutoMixStem[]
  {
    const stems: AutoMixStem[] = [];

    for (const { track, context, decision, metrics } of drafts) {
      if (metrics !== null) {
        stems.push({
          track: track.id,
          role: context.mixRole,
          bandsDb: metrics.bandsDb,
          gainDb: track.gainDb + decision.trimDb,
          adjustable: !context.autoOff && !context.optedOut.has("cuts") && ROLE_CHANNEL_CHAIN[context.role] !== undefined,
        });
      }
    }

    return stems;
  }

  private static roleTracks(input: AutoMixInput): ReadonlyMap<string, number>
  {
    const counts = new Map<string, number>();

    for (const track of input.plan.tracks) {
      const context = input.contexts.get(track.id);

      if (context !== undefined && context.parent === null && !track.mute) {
        counts.set(context.mixRole, (counts.get(context.mixRole) ?? 0) + 1);
      }
    }

    return counts;
  }

  private static profileId(requested: string | undefined): string
  {
    return requested !== undefined && AUTOMIX_PROFILES[requested] !== undefined ? requested : DEFAULT_AUTOMIX_PROFILE;
  }

  private static measurement(input: AutoMixInput, track: TrackPlan, context: AutoMixTrackContext, pending: StemAnalysisItem[]): { metrics: StemMetrics | null; state: AutoMixTrackState }
  {
    if (track.mute) {
      return { metrics: null, state: "muted" };
    }

    if (input.stems === null) {
      return { metrics: null, state: "unavailable" };
    }

    const notes = input.activity.get(track.id) ?? [];
    const plain = StemPlanBuilder.stem(input.plan, track, context, notes);
    const prepared = input.prepared?.get(track.id);
    const stem = prepared === undefined ? plain : StemPlanBuilder.choose(plain, () => StemPlanBuilder.prepared(input.plan, track, context, notes, prepared), input.stems, track.id);

    if (stem === null) {
      return { metrics: null, state: "silent" };
    }

    const found = input.stems.find(stem.key, track.id);
    const failure = input.stems.failure(stem.key);

    if (found?.fresh !== true && failure === null) {
      pending.push(stem);
    }

    if (context.autoOff) {
      return { metrics: found?.metrics ?? null, state: "off" };
    }

    if (failure !== null) {
      return { metrics: null, state: "unavailable" };
    }

    if (found === null) {
      return { metrics: null, state: "measuring" };
    }

    return { metrics: found.metrics, state: found.fresh ? "measured" : "measuring" };
  }

  private static decide(input: { track: TrackPlan; context: AutoMixTrackContext; profile: AutoMixProfile; metrics: StemMetrics | null; state: AutoMixTrackState; roleTracks: number }): AutoMixDecision
  {
    const { track, context, profile, metrics } = input;
    const spec = ROLE_CHANNEL_CHAIN[context.role];

    const base: AutoMixDecision = {
      track: track.id,
      role: context.mixRole,
      state: input.state,
      stemLufs: metrics?.integratedLufs ?? null,
      trimDb: 0,
      compressor: null,
      hpfHz: null,
      tiltDb: 0,
      cuts: [],
      pan: null,
      optedOut: [...context.optedOut],
    };

    if (metrics === null || context.autoOff) {
      return base;
    }

    const off = context.optedOut;

    return {
      ...base,
      trimDb: off.has("trim") ? 0 : (AutoMixLevels.trimDb(metrics, { role: context.mixRole, profile, staticBaseDb: track.gainDb - context.offsetDb, roleTracks: input.roleTracks }) ?? 0),
      compressor: off.has("comp") || spec?.compressor === null || spec === undefined ? null : AutoMixLevels.compressor(metrics),
      tiltDb: off.has("tilt") || spec === undefined ? 0 : AutoMixLevels.tiltDb(metrics, context.mixRole, profile),
    };
  }

  private static commit(track: TrackPlan, context: AutoMixTrackContext, decision: AutoMixDecision): AutoMixDecision
  {
    track.gainDb += decision.trimDb;

    if (decision.pan !== null) {
      track.pan = decision.pan;
    }

    AutoMixChannel.apply(track, context, decision);

    return decision;
  }

  private static lowestNotes(performed: PerformedScore): ReadonlyMap<string, number>
  {
    const lowest = new Map<string, number>();

    for (const event of performed.events) {
      if (event.kind === "note") {
        lowest.set(event.source.track, Math.min(event.midi, lowest.get(event.source.track) ?? event.midi));
      }
    }

    return lowest;
  }
}
