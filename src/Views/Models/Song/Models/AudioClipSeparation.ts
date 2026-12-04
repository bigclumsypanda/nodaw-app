import type { MusicAnalysisStatus } from "@/Application/Ports/Interfaces/MusicAnalysisPort";

import type { AudioClipSeparationView } from "../Types/AudioClipSeparationView";
import type { AudioClipView } from "../Types/AudioClipView";

export class AudioClipSeparation
{
  static of(clean: MusicAnalysisStatus | null, view: AudioClipView | null): AudioClipSeparationView
  {
    const noPack = clean?.state === "unavailable";
    const running = clean?.state === "running" ? Math.round(clean.fraction * 100) : null;
    const busy = running !== null || clean?.state === "queued" || view?.status === "preparing";
    const label = (key: AudioClipSeparationView["label"]): AudioClipSeparationView => ({ label: key, percent: running ?? 0, busy, noPack });

    switch (view?.status) {
      case "missing":
        return label("missing");

      case "failed":
        return label("failed");

      case "preparing":
        return label("preparingClip");

      case "waitingClean":
        return label(AudioClipSeparation.waiting(running, noPack));

      case "ready":
        return label(view.stem === "vocals" ? AudioClipSeparation.playing(view.playing, noPack) : "ready");

      default:
        return label("reading");
    }
  }

  private static waiting(running: number | null, noPack: boolean): AudioClipSeparationView["label"]
  {
    if (running !== null) {
      return "preparingClean";
    }

    return noPack ? "cleanUnavailable" : "waitingClean";
  }

  private static playing(playing: AudioClipView["playing"], noPack: boolean): AudioClipSeparationView["label"]
  {
    if (playing === "clean") {
      return "playingClean";
    }

    return noPack ? "playingFastNoPack" : "playingFast";
  }
}
