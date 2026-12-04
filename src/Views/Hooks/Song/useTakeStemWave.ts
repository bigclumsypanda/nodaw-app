import { useEffect, useState } from "react";

import type { StemPeaks } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import { TAKE_CLIP } from "@/Domain/Music/Takes/Config/TakeClipConfig";
import { AudioClipWave } from "@/Views/Models/Song/Models/AudioClipWave";
import { useTakeClips } from "@/Views/Providers/TakeClips/take-clips-context";

export function useTakeStemWave(file: string, stem: string, from: number, bars: number, points: number): readonly number[] | null
{
  const context = useTakeClips();
  const [, setVersion] = useState(0);
  const [peaks, setPeaks] = useState<StemPeaks | null>(null);
  const take = context?.clips.take(file) ?? null;
  const sha256 = take?.sha256 ?? null;

  useEffect(() => context?.clips.subscribe(() => setVersion((value) => value + 1)), [context]);

  useEffect(() => {
    let current = true;

    if (context !== null && sha256 !== null && stem !== TAKE_CLIP.originalStem) {
      void context.clips.waveforms.stem(sha256, stem, STEM_POINTS).then((read) => current && setPeaks(read));
    }

    return () => {
      current = false;
    };
  }, [context, sha256, stem]);

  return AudioClipWave.of(take, peaks, from, bars, points);
}

const STEM_POINTS = 4096;
