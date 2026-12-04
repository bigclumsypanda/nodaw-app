import { PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";
import type { ClipRegion } from "@/Application/Audio/Types/ClipRegion";
import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";
import type { PreparedTakeClip } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import type { PerformedAudioClip, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score, TrackDef, TrackTake } from "@/Domain/Music/Score/Types/ScoreAst";
import { TakeClipPlanner } from "@/Domain/Music/Takes/Models/TakeClipPlanner";
import type { TakeClipPlan } from "@/Domain/Music/Takes/Types/TakeClipPlan";

import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { TakeClipNeeds } from "../Interfaces/TakeClipNeeds";
import type { TakeClipSources } from "../Interfaces/TakeClipSources";
import type { TakeClipTake } from "../Interfaces/TakeClipTake";
import type { TrackPlanSources } from "../Interfaces/TrackPlanSources";
import { TakeClipRequests } from "./TakeClipRequests";

export class AudioTrackResolver
{
  static of(input: { readonly score: Score; readonly track: TrackDef; readonly sources: TrackPlanSources; readonly warnings: RenderPlanWarning[] }): InstrumentPlan
  {
    const { performed, framesAt, takes, takeNeeds: needs } = input.sources;

    return AudioTrackResolver.resolve({ score: input.score, performed, track: input.track, framesAt, takes, warnings: input.warnings, needs });
  }

  static resolve(input: {
    readonly score: Score;
    readonly performed: PerformedScore;
    readonly track: TrackDef;
    readonly framesAt: (tick: number) => number;
    readonly takes: TakeClipSources | null;
    readonly warnings: RenderPlanWarning[];
    readonly needs: TakeClipNeeds;
  }): InstrumentPlan
  {
    const { track, warnings } = input;
    const declared = input.score.takes.find((take) => take.name === track.take?.take);
    const take = declared === undefined ? null : (input.takes?.take(declared.file) ?? null);
    const clips = input.performed.audio.filter((clip) => clip.track === track.name);
    const regions: ClipRegion[] = [];

    const say = (reason: RenderPlanWarning["reason"], message: string): void => {
      warnings.push({ kind: "take", track: track.name, requested: track.take?.take ?? "", resolved: "", reason, message });
    };

    if (clips.length === 0 || track.take === null || input.takes === null) {
      return AudioTrackResolver.instrument(regions);
    }

    if (take === null) {
      say("take-missing", `track \`${track.name}\`: take \`${track.take.take}\` (${declared?.file ?? "?"}) is not an audio file of this project; the track is silent.`);

      return AudioTrackResolver.instrument(regions);
    }

    let preparing = 0;
    let unanalysed = 0;

    for (const clip of clips) {
      if (clip.params["mute"] === "on") {
        continue;
      }

      if (take.analysis === null && TakeClipPlanner.needsAnalysis(track.take.stem, clip.params)) {
        unanalysed += 1;
        continue;
      }

      const outcome = AudioTrackResolver.region({ ...input, clip, take, say });

      if (outcome.preparing) {
        preparing += 1;
      }

      if (outcome.region !== null) {
        regions.push(outcome.region);
      }
    }

    if (take.analysis === null) {
      input.needs.analyses.add(take.sha256);
    }

    if (unanalysed > 0 && take.analysed !== true) {
      say("take-preparing", `track \`${track.name}\`: take ${take.name} is not analyzed yet; its clips play once it is.`);
    }

    if (preparing > 0) {
      say("take-preparing", `track \`${track.name}\`: ${preparing} clip${preparing === 1 ? " is" : "s are"} being prepared; ${preparing === 1 ? "it plays" : "they play"} once ready.`);
    }

    if (AudioTrackResolver.overlaps(regions)) {
      say("take-quality", `track \`${track.name}\`: some clips overlap and play over each other; a clip longer than its section plays on over the next ones, so shorten it or remove the later clip.`);
    }

    return AudioTrackResolver.instrument(regions);
  }

  private static overlaps(regions: readonly ClipRegion[]): boolean
  {
    const sorted = [...regions].sort((left, right) => left.atFrame - right.atFrame);

    return sorted.some((region, index) => {
      const next = sorted[index + 1];

      return next !== undefined && next.atFrame < region.atFrame + region.lengthFrames - region.fadeOutFrames - next.fadeInFrames;
    });
  }

  private static region(input: {
    readonly track: TrackDef;
    readonly clip: PerformedAudioClip;
    readonly take: TakeClipTake;
    readonly framesAt: (tick: number) => number;
    readonly takes: TakeClipSources | null;
    readonly needs: TakeClipNeeds;
    readonly say: (reason: RenderPlanWarning["reason"], message: string) => void;
  }): { readonly region: ClipRegion | null; readonly preparing: boolean }
  {
    const { clip, take, needs, say } = input;
    const stem = input.track.take ?? { take: take.name, stem: "vocals" };
    const plan = TakeClipPlanner.plan(TakeClipRequests.input(take, stem, clip));
    const none = { region: null, preparing: false };

    if (!plan.ok) {
      say("take-refused", `track \`${input.track.name}\` in ${clip.section}: ${plan.reason}`);

      return none;
    }

    for (const warning of plan.warnings) {
      say("take-quality", `track \`${input.track.name}\` in ${clip.section}: ${warning}`);
    }

    if (plan.clean !== null) {
      needs.clean.push({ sha256: take.sha256, ...plan.clean });
    }

    if (plan.missing) {
      say("take-missing", `track \`${input.track.name}\` in ${clip.section}: the take's ${input.track.take?.stem ?? "stem"} is not on this computer; analyze the take again in Files.`);

      return none;
    }

    const request = TakeClipRequests.request(take.sha256, plan);

    if (request === null) {
      return { region: null, preparing: true };
    }

    const key = TakeClipRequests.key(request);
    const prepared = input.takes?.prepared(key);
    const failure = input.takes?.failure(key);

    if (failure !== undefined) {
      say("take-refused", `track \`${input.track.name}\` in ${clip.section}: the clip could not be prepared (${failure}).`);

      return none;
    }

    if (prepared !== undefined) {
      return { region: AudioTrackResolver.placed(clip, plan, prepared, input.framesAt), preparing: false };
    }

    needs.clips.set(key, request);

    return { region: plan.separation === "clean" ? AudioTrackResolver.fastStandIn(input, stem) : null, preparing: true };
  }

  private static fastStandIn(input: {
    readonly clip: PerformedAudioClip;
    readonly take: TakeClipTake;
    readonly framesAt: (tick: number) => number;
    readonly takes: TakeClipSources | null;
  }, stem: TrackTake): ClipRegion | null
  {
    const clip = { ...input.clip, params: { ...input.clip.params, separation: "fast" } };
    const plan = TakeClipPlanner.plan(TakeClipRequests.input(input.take, stem, clip));
    const request = plan.ok ? TakeClipRequests.request(input.take.sha256, plan) : null;
    const prepared = request === null ? undefined : input.takes?.prepared(TakeClipRequests.key(request));

    return plan.ok && prepared !== undefined ? AudioTrackResolver.placed(input.clip, plan, prepared, input.framesAt) : null;
  }

  private static placed(clip: PerformedAudioClip, plan: Extract<TakeClipPlan, { ok: true }>, prepared: PreparedTakeClip, framesAt: (tick: number) => number): ClipRegion
  {
    const at = typeof clip.params["at"] === "number" ? clip.params["at"] : 1;
    const beat = typeof clip.params["beat"] === "number" ? clip.params["beat"] : 1;
    const length = Math.min(prepared.frames, Math.round(plan.playSeconds * PLAN_SAMPLE_RATE));
    const fade = (seconds: number): number => Math.min(Math.round(seconds * PLAN_SAMPLE_RATE), Math.floor(length / 2));

    return {
      path: prepared.path,
      atFrame: framesAt(clip.startTick + (at - 1) * clip.barTicks + Math.round(((beat - 1) * clip.barTicks) / clip.meterNum)),
      lengthFrames: length,
      offsetFrames: 0,
      gainDb: plan.gainDb,
      fadeInFrames: fade(plan.fadeInSeconds),
      fadeOutFrames: fade(plan.fadeOutSeconds),
    };
  }

  private static instrument(regions: readonly ClipRegion[]): InstrumentPlan
  {
    return { kind: "clip", gainDb: 0, params: { regions } };
  }
}
