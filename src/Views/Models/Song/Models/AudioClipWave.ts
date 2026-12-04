import type { TakeClipTake } from "@/Application/Audio/Interfaces/TakeClipTake";
import type { StemPeaks } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import { TakeReading } from "@/Domain/Music/Takes/Models/TakeReading";

import { AUDIO_CLIP_WAVE } from "../Config/AudioClipConfig";
import type { AudioWaveBar } from "../Types/AudioWaveBar";

export class AudioClipWave
{
  static of(take: TakeClipTake | null, peaks: StemPeaks | null, from: number, bars: number, points: number): readonly number[] | null
  {
    if (take?.analysis === null || take === null || peaks === null || peaks.peaks.length === 0 || peaks.seconds <= 0 || bars < 1) {
      return null;
    }

    const read = TakeReading.of(take.analysis, take.metadata).analysis;
    const start = read.bars[from - 1]?.start;
    const end = read.bars[from + bars - 2]?.end;

    if (start === undefined || end === undefined || end <= start) {
      return null;
    }

    const at = (seconds: number): number => Math.min(peaks.peaks.length, Math.max(0, Math.floor((seconds / peaks.seconds) * peaks.peaks.length)));

    return Array.from({ length: points }, (_, slot) => {
      const from = at(start + ((end - start) * slot) / points);
      const to = Math.max(from + 1, at(start + ((end - start) * (slot + 1)) / points));

      return peaks.peaks.slice(from, to).reduce((peak, value) => Math.max(peak, value), 0);
    });
  }

  static span(peaks: StemPeaks, seconds: { readonly start: number; readonly end: number } | null): readonly number[]
  {
    if (seconds === null || peaks.seconds <= 0) {
      return peaks.peaks;
    }

    const at = (time: number): number => Math.min(peaks.peaks.length, Math.max(0, Math.round((time / peaks.seconds) * peaks.peaks.length)));
    const from = at(seconds.start);

    return peaks.peaks.slice(from, Math.max(from + 1, at(seconds.end)));
  }

  static bars(wave: readonly number[], width: number, height: number, scale: number | null = null): AudioWaveBar[]
  {
    const { barStep, barWidth, minBar } = AUDIO_CLIP_WAVE;
    const count = Math.floor(width / barStep);
    const loudest = scale ?? wave.reduce((peak, value) => Math.max(peak, value), 0);

    if (count <= 0 || height <= 0 || wave.length === 0) {
      return [];
    }

    return Array.from({ length: count }, (_, index) => {
      const from = Math.floor((index * wave.length) / count);
      const to = Math.max(from + 1, Math.floor(((index + 1) * wave.length) / count));
      const peak = wave.slice(from, to).reduce((max, value) => Math.max(max, value), 0);
      const size = Math.max(minBar, loudest > 0 ? (Math.min(peak, loudest) / loudest) * (height - 2) : minBar);

      return { x: index * barStep + (barStep - barWidth) / 2, y: (height - size) / 2, width: barWidth, height: size };
    });
  }
}
