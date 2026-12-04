import { invoke, type InvokeArgs } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import type { TonalProfile } from "@/Application/Audio/Types/TonalProfile";
import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";

import type {
  AnalysisPort,
  CollectProjectRequest,
  CollectProjectResult,
  ExportDawprojectRequest,
  ExportDawprojectResult,
  ExportGameRequest,
  ExportGameResult,
  ExportLoopRequest,
  ExportLoopResult,
  ExportMidiRequest,
  ExportMidiResult,
  ExportReaperRequest,
  ExportReaperResult,
  ExportSfxVariantsRequest,
  ExportSfxVariantsResult,
  ExportStemsRequest,
  ExportStemsResult,
  InternalImageRequest,
  InternalImageResult,
  ListenAnalysisRequest,
  ListenAnalysisResult,
  ReferenceAnalysis,
  RenderExportRequest,
  RenderExportResult,
  SfxMetricsEntry,
  SfxMetricsRequest,
  StemAnalysisItem,
  StemAnalysisResult,
} from "@/Application/Ports/Interfaces/AnalysisPort";
import type { ExportProgress } from "@/Application/Ports/Interfaces/ExportProgress";
import type { ExportSongRequest } from "@/Application/Ports/Interfaces/ExportSongRequest";
import type { ExportSongResult } from "@/Application/Ports/Interfaces/ExportSongResult";
import type { ExportSongsRequest } from "@/Application/Ports/Interfaces/ExportSongsRequest";
import type { ExportSongsResult } from "@/Application/Ports/Interfaces/ExportSongsResult";
import type { RenderSongRequest } from "@/Application/Ports/Interfaces/RenderSongRequest";
import type { SongsExportProgress } from "@/Application/Ports/Interfaces/SongsExportProgress";

import { EXPORT_PROGRESS_EVENT, SONGS_EXPORT_PROGRESS_EVENT } from "../Config/SongsExportConfig";

export class AnalysisAdapter
{
  static create(): AnalysisPort
  {
    return {
      listenAnalysis: (request: ListenAnalysisRequest, signal?: AbortSignal): Promise<ListenAnalysisResult> => AnalysisAdapter.listen(request, signal),
      pickReference: (): Promise<ReferenceAnalysis | null> => AnalysisAdapter.call<ReferenceAnalysis | null>("analysis.pick_reference"),
      measureReference: (base64: string): Promise<TonalProfile> => AnalysisAdapter.call<TonalProfile>("analysis.measure_reference", { request: { base64 } }),
      analyzeStems: (stems: readonly StemAnalysisItem[], channel: string | null = null): Promise<readonly StemAnalysisResult[]> =>
        AnalysisAdapter.call<readonly StemAnalysisResult[]>("analysis.stems", { request: { stems: stems.map(({ key, plan, windows }) => ({ key, plan, windows })), channel } }),
      cancelStems: (channel: string): Promise<void> => AnalysisAdapter.call<void>("analysis.cancel_stems", { request: { channel } }),
      cachedStems: (keys: readonly string[]): Promise<readonly StemAnalysisResult[]> => AnalysisAdapter.call<readonly StemAnalysisResult[]>("analysis.cached_stems", { request: { keys } }),
      renderInternalImage: (request: InternalImageRequest): Promise<InternalImageResult> => AnalysisAdapter.call<InternalImageResult>("analysis.render_internal_image", { request }),
      exportSong: (request: ExportSongRequest): Promise<ExportSongResult | null> => AnalysisAdapter.call<ExportSongResult | null>("export.song", { request }),
      pickExportFolder: (): Promise<string | null> => AnalysisAdapter.call<string | null>("export.pick_folder"),
      exportSongs: (request: ExportSongsRequest): Promise<ExportSongsResult> => AnalysisAdapter.call<ExportSongsResult>("export.songs", { request }),
      cancelExportSongs: (run: string): Promise<void> => AnalysisAdapter.call<void>("export.cancel_songs", { request: { run } }),
      listenForSongsExportProgress: (listener: (progress: SongsExportProgress) => void): Promise<() => void> =>
        listen<SongsExportProgress>(SONGS_EXPORT_PROGRESS_EVENT, (event) => listener(event.payload)),
      listenForExportProgress: (listener: (progress: ExportProgress) => void): Promise<() => void> => listen<ExportProgress>(EXPORT_PROGRESS_EVENT, (event) => listener(event.payload)),
      exportLoop: (request: ExportLoopRequest): Promise<ExportLoopResult | null> => AnalysisAdapter.call<ExportLoopResult | null>("export.loop", { request }),
      exportMidi: (request: ExportMidiRequest): Promise<ExportMidiResult | null> => AnalysisAdapter.call<ExportMidiResult | null>("export.midi", { request }),
      exportStems: (request: ExportStemsRequest): Promise<ExportStemsResult | null> => AnalysisAdapter.call<ExportStemsResult | null>("export.stems", { request }),
      exportGame: (request: ExportGameRequest): Promise<ExportGameResult | null> => AnalysisAdapter.call<ExportGameResult | null>("export.game", { request }),
      collectProject: (request: CollectProjectRequest): Promise<CollectProjectResult | null> => AnalysisAdapter.call<CollectProjectResult | null>("export.collect", { request }),
      exportDawproject: (request: ExportDawprojectRequest): Promise<ExportDawprojectResult | null> => AnalysisAdapter.call<ExportDawprojectResult | null>("export.dawproject", { request }),
      exportReaper: (request: ExportReaperRequest): Promise<ExportReaperResult | null> => AnalysisAdapter.call<ExportReaperResult | null>("export.reaper", { request }),
      exportSfxVariants: (request: ExportSfxVariantsRequest): Promise<ExportSfxVariantsResult | null> => AnalysisAdapter.call<ExportSfxVariantsResult | null>("export.sfx_variants", { request }),
      sfxMetrics: (request: SfxMetricsRequest): Promise<readonly SfxMetricsEntry[]> => AnalysisAdapter.call<readonly SfxMetricsEntry[]>("analysis.sfx_metrics", { request }),
      renderExport: (request: RenderExportRequest): Promise<RenderExportResult> => AnalysisAdapter.call<RenderExportResult>("export.render", { request }),
      renderSong: (request: RenderSongRequest, signal?: AbortSignal): Promise<RenderExportResult> => AnalysisAdapter.cancellable<RenderExportResult>("export.render_song", request, signal),
    };
  }

  private static listen(request: ListenAnalysisRequest, signal?: AbortSignal): Promise<ListenAnalysisResult>
  {
    return AnalysisAdapter.cancellable<ListenAnalysisResult>("analysis.listen", request, signal);
  }

  private static async cancellable<T>(command: string, request: object, signal?: AbortSignal): Promise<T>
  {
    if (signal === undefined) {
      return AnalysisAdapter.call<T>(command, { request });
    }

    const cancelId = crypto.randomUUID();

    const cancel = (): void => {
      void invoke<void>("analysis.cancel_listen", { request: { cancelId } });
    };

    signal.addEventListener("abort", cancel, { once: true });

    try {
      if (signal.aborted) {
        cancel();
      }

      return await AnalysisAdapter.call<T>(command, { request: { ...request, cancelId } });
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }

  private static async call<T>(command: string, args?: InvokeArgs): Promise<T>
  {
    try {
      return await invoke<T>(command, args);
    } catch (error) {
      throw NativeErrorMapper.fromPayload(error);
    }
  }
}
