import type { TakeClipSources } from "@/Application/Audio/Interfaces/TakeClipSources";
import { TakeClipRequests } from "@/Application/Audio/Models/TakeClipRequests";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { TAKE_CLIP } from "@/Domain/Music/Takes/Config/TakeClipConfig";
import { TakeReading } from "@/Domain/Music/Takes/Models/TakeReading";
import type { TakeClipPlan } from "@/Domain/Music/Takes/Types/TakeClipPlan";

import type { AudioClipView } from "../Types/AudioClipView";
import type { ClipSelection } from "../Types/ClipSelection";
import { AudioClipOccurrence } from "./AudioClipOccurrence";

export class AudioClipPanelModel
{
  static of(score: Score, performed: PerformedScore, selection: ClipSelection, sources: TakeClipSources): AudioClipView | null
  {
    const clip = AudioClipOccurrence.clip(score, selection) ?? undefined;

    const track = score.tracks.find((candidate) => candidate.name === selection.track);
    const declared = score.takes.find((candidate) => candidate.name === track?.take?.take);

    if (clip === undefined || track?.take === null || track === undefined || declared === undefined) {
      return null;
    }

    const params = clip.params;
    const placed = performed.audio.find((candidate) => candidate.line === clip.line && (selection.occurrence === null || candidate.occurrence === selection.occurrence)) ?? null;
    const source = sources.take(declared.file);
    const number = (name: string, fallback: number): number => (typeof params[name] === "number" ? Number(params[name]) : fallback);
    const word = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => (allowed.includes(params[name] as T) ? (params[name] as T) : fallback);

    const asIs = params["from"] === undefined;

    const view: AudioClipView = {
      track: track.name,
      file: declared.file,
      label: declared.label ?? declared.file,
      stem: track.take.stem,
      asIs,
      offset: number("offset", 0),
      from: number("from", 1),
      bars: number("bars", asIs ? 0 : 1),
      at: number("at", 1),
      beat: number("beat", 1),
      beats: placed?.meterNum ?? score.header.meterNum,
      gain: number("gain", 0),
      semitones: typeof params["semitones"] === "number" ? params["semitones"] : null,
      warp: params["warp"] !== "off",
      reverse: params["reverse"] === "on",
      formants: word("formants", ["keep", "shift"], track.take.stem === "vocals" ? "keep" : "shift"),
      fadeIn: number("fadein", number("fade", TAKE_CLIP.fadeMs)),
      fadeOut: number("fadeout", number("fade", TAKE_CLIP.fadeMs)),
      muted: params["mute"] === "on",
      separation: word("separation", ["auto", "clean", "fast"], "auto"),
      autoSemitones: null,
      playing: null,
      warnings: [],
      refusal: null,
      failure: null,
      takeBars: null,
      sectionBars: placed?.bars ?? 0,
      status: "reading",
      preparedPath: null,
    };

    const analysis = source?.analysis ?? null;
    const plan = source === null || placed === null ? null : TakeClipRequests.plan(source, track.take, placed);

    if (source === null || placed === null || plan === null) {
      return view;
    }

    const auto = TakeClipRequests.plan(source, track.take, { ...placed, params: Object.fromEntries(Object.entries(params).filter(([name]) => name !== "semitones")) });
    const takeBars = analysis === null ? null : TakeReading.of(analysis, source.metadata).analysis.bars.length;

    if (!plan.ok) {
      return { ...view, refusal: plan.reason, takeBars, status: "refused" };
    }

    const request = TakeClipRequests.request(source.sha256, plan);
    const key = request === null ? null : TakeClipRequests.key(request);
    const failure = key === null ? undefined : sources.failure(key);
    const preparedClip = key === null ? undefined : sources.prepared(key);
    const prepared = preparedClip !== undefined;

    return {
      ...view,
      preparedPath: preparedClip?.path ?? null,
      autoSemitones: auto?.ok === true ? auto.semitones : null,
      playing: prepared ? plan.separation : null,
      warnings: plan.warnings,
      takeBars,
      failure: failure ?? null,
      status: AudioClipPanelModel.status(plan, failure, prepared),
    };
  }

  private static status(plan: Extract<TakeClipPlan, { ok: true }>, failure: string | undefined, prepared: boolean): AudioClipView["status"]
  {
    if (plan.missing) {
      return "missing";
    }

    if (plan.file === null) {
      return "waitingClean";
    }

    if (failure !== undefined) {
      return "failed";
    }

    return prepared ? "ready" : "preparing";
  }
}
