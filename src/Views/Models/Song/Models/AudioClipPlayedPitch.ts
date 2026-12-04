import type { TakeClipSources } from "@/Application/Audio/Interfaces/TakeClipSources";
import { TakeClipRequests } from "@/Application/Audio/Models/TakeClipRequests";

import type { SongAudioClip } from "../Types/SongAudioClip";

export class AudioClipPlayedPitch
{
  static semitones(sources: TakeClipSources | null, audio: SongAudioClip): number | null
  {
    const take = sources?.take(audio.file) ?? null;
    const plan = audio.placed === null ? null : TakeClipRequests.plan(take, audio.take, audio.placed);

    return plan?.ok === true ? plan.semitones : null;
  }
}
