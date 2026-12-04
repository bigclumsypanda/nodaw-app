import { useEffect, useState } from "react";

import type { MusicAnalysisPort, StemPeaks } from "@/Application/Ports/Interfaces/MusicAnalysisPort";

export function useTakePeaks(audio: Pick<MusicAnalysisPort, "takePeaks">, sha256: string, points: number): StemPeaks | null
{
  const [peaks, setPeaks] = useState<StemPeaks | null>(null);

  useEffect(() => {
    let live = true;

    audio.takePeaks(sha256, points).then((result) => live && setPeaks(result), () => live && setPeaks(null));

    return () => {
      live = false;
    };
  }, [audio, points, sha256]);

  return peaks;
}
