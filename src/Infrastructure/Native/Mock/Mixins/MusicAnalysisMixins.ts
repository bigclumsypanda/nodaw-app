import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import type { MusicAnalysisPort, MusicAnalysisStatus, PreparedTakeClip, StemPeaks, TakeSources } from "@/Application/Ports/Interfaces/MusicAnalysisPort";

import type { MockNativeBridge } from "../Models/MockNativeBridge";

const UNAVAILABLE: MusicAnalysisStatus = { state: "unavailable", message: "Analyzing audio takes needs the desktop app" };

export const musicAnalysisMockMethods: ThisType<MockNativeBridge> & MusicAnalysisPort = {
  requestMusicAnalysis(this: MockNativeBridge): Promise<MusicAnalysisStatus>
  {
    this.calls.push("requestMusicAnalysis");

    return Promise.resolve(UNAVAILABLE);
  },

  musicAnalysisStatus(this: MockNativeBridge): Promise<MusicAnalysisStatus>
  {
    return Promise.resolve(UNAVAILABLE);
  },

  getMusicAnalysis(this: MockNativeBridge): Promise<SongAnalysis | null>
  {
    return Promise.resolve(null);
  },

  cancelMusicAnalysis(this: MockNativeBridge): Promise<MusicAnalysisStatus>
  {
    return Promise.resolve({ state: "idle" });
  },

  requestCleanVocals(this: MockNativeBridge): Promise<MusicAnalysisStatus>
  {
    return Promise.resolve(UNAVAILABLE);
  },

  cleanVocalsStatus(this: MockNativeBridge): Promise<MusicAnalysisStatus>
  {
    return Promise.resolve(UNAVAILABLE);
  },

  stemPeaks(this: MockNativeBridge): Promise<StemPeaks>
  {
    return Promise.reject(new Error("the take has no stems in the web build"));
  },

  takePeaks(this: MockNativeBridge): Promise<StemPeaks>
  {
    return Promise.reject(new Error("audio takes are not decoded in the web build"));
  },

  stemAudio(this: MockNativeBridge): Promise<Uint8Array>
  {
    return Promise.reject(new Error("the take has no stems in the web build"));
  },

  listenForMusicAnalysisProgress(this: MockNativeBridge): Promise<() => void>
  {
    return Promise.resolve(() => undefined);
  },

  prepareTakeClip(this: MockNativeBridge): Promise<PreparedTakeClip>
  {
    return Promise.reject(new Error("take clips are prepared in the desktop app"));
  },

  cancelTakeClip(this: MockNativeBridge): Promise<void>
  {
    return Promise.resolve();
  },

  takeSources(this: MockNativeBridge): Promise<TakeSources>
  {
    return Promise.resolve({ stems: [], clean: [] });
  },

  takeClipPeaks(this: MockNativeBridge): Promise<StemPeaks>
  {
    return Promise.reject(new Error("take clips are prepared in the desktop app"));
  },
};
