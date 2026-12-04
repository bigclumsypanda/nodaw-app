import type { TakeClipPlacement } from "@/Application/Audio/Interfaces/TakeClipPlacement";
import type { TakeClipTake } from "@/Application/Audio/Interfaces/TakeClipTake";
import type { TakeClipRequest } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import type { TrackTake } from "@/Domain/Music/Score/Types/ScoreAst";
import type { TakeClipInput } from "@/Domain/Music/Takes/Interfaces/TakeClipInput";
import { TakeClipPlanner } from "@/Domain/Music/Takes/Models/TakeClipPlanner";
import type { TakeClipPlan } from "@/Domain/Music/Takes/Types/TakeClipPlan";
import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";

export class TakeClipRequests
{
  static input(take: TakeClipTake, stem: TrackTake, clip: TakeClipPlacement): TakeClipInput
  {
    return {
      take: { name: stem.take, sha256: take.sha256, analysis: take.analysis, metadata: take.metadata, cleanVocals: take.clean, stems: take.stems },
      stem: stem.stem,
      params: clip.params,
      section: { bars: clip.bars, tempo: clip.tempo, meterNum: clip.meterNum, meterDen: clip.meterDen, keyTonic: MidiPitch.tonicPc(clip.keyTonic) ?? 0, keyMode: clip.keyMode },
      following: clip.following,
    };
  }

  static plan(take: TakeClipTake | null, stem: TrackTake, clip: TakeClipPlacement): TakeClipPlan | null
  {
    if (take === null || (take.analysis === null && TakeClipPlanner.needsAnalysis(stem.stem, clip.params))) {
      return null;
    }

    return TakeClipPlanner.plan(TakeClipRequests.input(take, stem, clip));
  }

  static request(sha256: string, plan: TakeClipPlan): TakeClipRequest | null
  {
    if (!plan.ok || plan.file === null || plan.sourceSha256 === null) {
      return null;
    }

    return {
      sha256,
      file: plan.file,
      sourceSha256: plan.sourceSha256,
      fileStartSeconds: plan.fileStartSeconds,
      sourceBeats: plan.sourceBeats,
      targetBeats: plan.targetBeats,
      semitones: plan.semitones,
      keepFormants: plan.keepFormants,
      ...(plan.reverse ? { reverse: true as const } : {}),
    };
  }

  static key(request: TakeClipRequest): string
  {
    return JSON.stringify(request);
  }
}
