import { AUDIO_CLIP_DRAG } from "../Config/AudioClipDragConfig";

export class AudioClipNormalize
{
  static readonly TARGET_DB = -1;

  static gain(peaks: readonly number[]): number | null
  {
    const loudest = peaks.reduce((peak, value) => Math.max(peak, value), 0);

    if (loudest <= 0) {
      return null;
    }

    const gain = AudioClipNormalize.TARGET_DB - 20 * Math.log10(loudest);
    const step = AUDIO_CLIP_DRAG.gainStepDb;

    // Rounded down to the step, so the peak never goes over the target.
    return Math.min(AUDIO_CLIP_DRAG.maxGainDb, Math.max(AUDIO_CLIP_DRAG.minGainDb, Math.floor(gain / step) * step));
  }
}
