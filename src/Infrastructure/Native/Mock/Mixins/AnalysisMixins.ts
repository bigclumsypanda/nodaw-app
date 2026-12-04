import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";

import type { MockNativeBridge } from "../Models/MockNativeBridge";

export const analysisMockMethods: ThisType<MockNativeBridge> & AnalysisPort = {
  listenAnalysis(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("listenAnalysis");

    return Promise.reject(new Error("analysis is not available in dev:web"));
  },

  analyzeStems(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("analyzeStems");

    return Promise.reject(new Error("stem analysis is not available in dev:web"));
  },

  cancelStems(this: MockNativeBridge): Promise<void>
  {
    this.calls.push("cancelStems");

    return Promise.resolve();
  },

  cachedStems(this: MockNativeBridge): Promise<readonly never[]>
  {
    this.calls.push("cachedStems");

    return Promise.resolve([]);
  },

  pickReference(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("pickReference");

    return Promise.reject(new Error("reference analysis is not available in dev:web"));
  },

  measureReference(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("measureReference");

    return Promise.reject(new Error("reference analysis is not available in dev:web"));
  },

  renderInternalImage(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("renderInternalImage");

    return Promise.reject(new Error("analysis is not available in dev:web"));
  },

  exportSong(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("exportSong");

    return Promise.reject(new Error("MP3 song export is not available in dev:web"));
  },

  renderSong(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("renderSong");

    return Promise.reject(new Error("rendering is not available in dev:web"));
  },

  pickExportFolder(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("pickExportFolder");

    return Promise.reject(new Error("songs export is not available in dev:web"));
  },

  exportSongs(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("exportSongs");

    return Promise.reject(new Error("songs export is not available in dev:web"));
  },

  cancelExportSongs(this: MockNativeBridge): Promise<void>
  {
    this.calls.push("cancelExportSongs");

    return Promise.resolve();
  },

  listenForSongsExportProgress(this: MockNativeBridge): Promise<() => void>
  {
    return Promise.resolve(() => undefined);
  },

  listenForExportProgress(this: MockNativeBridge): Promise<() => void>
  {
    return Promise.resolve(() => undefined);
  },

  exportLoop(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("exportLoop");

    return Promise.reject(new Error("loop export is not available in dev:web"));
  },

  exportStems(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("exportStems");

    return Promise.reject(new Error("stem export is not available in dev:web"));
  },

  exportMidi(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("exportMidi");

    return Promise.reject(new Error("MIDI export is not available in dev:web"));
  },

  exportGame(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("exportGame");

    return Promise.reject(new Error("game export is not available in dev:web"));
  },

  collectProject(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("collectProject");

    return Promise.reject(new Error("collect is not available in dev:web"));
  },

  exportDawproject(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("exportDawproject");

    return Promise.reject(new Error("DAWproject export is not available in dev:web"));
  },

  exportReaper(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("exportReaper");

    return Promise.reject(new Error("Reaper export is not available in dev:web"));
  },

  exportSfxVariants(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("exportSfxVariants");

    return Promise.reject(new Error("SFX export is not available in dev:web"));
  },

  sfxMetrics(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("sfxMetrics");

    return Promise.reject(new Error("SFX metrics are not available in dev:web"));
  },

  renderExport(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("renderExport");

    return Promise.reject(new Error("rendering is not available in dev:web"));
  },
};
