import type { MusicAnalysisPort, StemPeaks } from "@/Application/Ports/Interfaces/MusicAnalysisPort";

import { TAKE_KEPT_WAVEFORMS } from "../Config/TakeClipStoreConfig";

export class TakeWaveforms
{
  private readonly port: Pick<MusicAnalysisPort, "stemPeaks" | "takeClipPeaks">;
  private readonly kept = new Map<string, Promise<StemPeaks | null>>();

  constructor(port: Pick<MusicAnalysisPort, "stemPeaks" | "takeClipPeaks">)
  {
    this.port = port;
  }

  stem(sha256: string, stem: string, points: number): Promise<StemPeaks | null>
  {
    return this.read(`stem:${sha256}/${stem}/${points}`, () => this.port.stemPeaks(sha256, stem as "vocals", points));
  }

  clip(path: string, points: number): Promise<StemPeaks | null>
  {
    return this.read(`clip:${path}/${points}`, () => this.port.takeClipPeaks(path, points));
  }

  clear(): void
  {
    this.kept.clear();
  }

  private read(key: string, load: () => Promise<StemPeaks>): Promise<StemPeaks | null>
  {
    const kept = this.kept.get(key);

    if (kept !== undefined) {
      this.kept.delete(key);
      this.kept.set(key, kept);

      return kept;
    }

    const reading = load().catch(() => {
      this.kept.delete(key);

      return null;
    });

    this.kept.set(key, reading);

    for (const old of this.kept.keys()) {
      if (this.kept.size <= TAKE_KEPT_WAVEFORMS) {
        break;
      }

      this.kept.delete(old);
    }

    return reading;
  }
}
