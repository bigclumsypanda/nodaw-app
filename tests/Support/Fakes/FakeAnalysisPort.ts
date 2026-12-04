import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";
import type { TonalProfile } from "@/Application/Audio/Types/TonalProfile";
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
import type { ExportSongRequest } from "@/Application/Ports/Interfaces/ExportSongRequest";
import type { ExportSongResult } from "@/Application/Ports/Interfaces/ExportSongResult";
import type { ExportSongsRequest } from "@/Application/Ports/Interfaces/ExportSongsRequest";
import type { ExportSongsResult } from "@/Application/Ports/Interfaces/ExportSongsResult";
import type { RenderSongRequest } from "@/Application/Ports/Interfaces/RenderSongRequest";
import type { SongsExportProgress } from "@/Application/Ports/Interfaces/SongsExportProgress";

export class FakeAnalysisPort implements AnalysisPort
{
  metrics: readonly SfxMetricsEntry[] = [];
  readonly metricsRequests: SfxMetricsRequest[] = [];
  exportResult: ExportSfxVariantsResult | null = { directory: "/mem/sfx", files: [] };
  readonly exportRequests: ExportSfxVariantsRequest[] = [];
  waveform: readonly number[] = [];
  readonly listenRequests: ListenAnalysisRequest[] = [];
  readonly listenSignals: (AbortSignal | undefined)[] = [];
  onListen: (() => void) | null = null;
  stemMetrics: ((item: StemAnalysisItem) => StemMetrics) | null = null;
  stemError: ((item: StemAnalysisItem) => string | null) | null = null;
  readonly stemRequests: (readonly StemAnalysisItem[])[] = [];
  reference: ReferenceAnalysis | null = null;

  listenAnalysis(request: ListenAnalysisRequest, signal?: AbortSignal): Promise<ListenAnalysisResult>
  {
    this.listenRequests.push(request);
    this.listenSignals.push(signal);
    this.onListen?.();

    return Promise.resolve({
      method: "fake",
      frames: 0,
      spectrogramPngBase64: "",
      spectrogramWidth: 0,
      spectrogramHeight: 0,
      waveform: this.waveform,
      metrics: {},
    });
  }

  readonly cancelledChannels: string[] = [];
  readonly kept = new Map<string, StemAnalysisResult>();

  cachedStems(keys: readonly string[]): Promise<readonly StemAnalysisResult[]>
  {
    return Promise.resolve(keys.flatMap((key) => this.kept.get(key) ?? []));
  }

  cancelStems(channel: string): Promise<void>
  {
    this.cancelledChannels.push(channel);

    return Promise.resolve();
  }

  analyzeStems(stems: readonly StemAnalysisItem[]): Promise<readonly StemAnalysisResult[]>
  {
    this.stemRequests.push(stems);

    const measure = this.stemMetrics;

    if (measure === null) {
      return Promise.reject(new Error("no stem analysis"));
    }

    return Promise.resolve(stems.map((item) => {
      const error = this.stemError?.(item) ?? null;

      return { key: item.key, metrics: error === null ? measure(item) : null, window: item.windows[0] ?? null, error };
    }));
  }

  pickReference(): Promise<ReferenceAnalysis | null>
  {
    return Promise.resolve(this.reference);
  }

  measureReference(): Promise<TonalProfile>
  {
    return this.reference === null ? Promise.reject(new Error("no reference")) : Promise.resolve(this.reference.profile);
  }

  renderInternalImage(_request: InternalImageRequest): Promise<InternalImageResult>
  {
    return Promise.reject(new Error("not implemented"));
  }

  exportSong(_request: ExportSongRequest): Promise<ExportSongResult | null>
  {
    return Promise.resolve(null);
  }

  renderSong(_request: RenderSongRequest): Promise<RenderExportResult>
  {
    return Promise.reject(new Error("not implemented"));
  }

  pickExportFolder(): Promise<string | null>
  {
    return Promise.resolve(null);
  }

  exportSongs(_request: ExportSongsRequest): Promise<ExportSongsResult>
  {
    return Promise.reject(new Error("not implemented"));
  }

  cancelExportSongs(_run: string): Promise<void>
  {
    return Promise.resolve();
  }

  listenForSongsExportProgress(_listener: (progress: SongsExportProgress) => void): Promise<() => void>
  {
    return Promise.resolve(() => undefined);
  }

  listenForExportProgress(): Promise<() => void>
  {
    return Promise.resolve(() => undefined);
  }

  exportLoop(_request: ExportLoopRequest): Promise<ExportLoopResult | null>
  {
    return Promise.resolve(null);
  }

  exportStems(_request: ExportStemsRequest): Promise<ExportStemsResult | null>
  {
    return Promise.resolve(null);
  }

  exportMidi(_request: ExportMidiRequest): Promise<ExportMidiResult | null>
  {
    return Promise.resolve(null);
  }

  exportGame(_request: ExportGameRequest): Promise<ExportGameResult | null>
  {
    return Promise.resolve(null);
  }

  collectProject(_request: CollectProjectRequest): Promise<CollectProjectResult | null>
  {
    return Promise.resolve(null);
  }

  exportDawproject(_request: ExportDawprojectRequest): Promise<ExportDawprojectResult | null>
  {
    return Promise.resolve(null);
  }

  exportReaper(_request: ExportReaperRequest): Promise<ExportReaperResult | null>
  {
    return Promise.resolve(null);
  }

  exportSfxVariants(request: ExportSfxVariantsRequest): Promise<ExportSfxVariantsResult | null>
  {
    this.exportRequests.push(request);

    return Promise.resolve(this.exportResult);
  }

  sfxMetrics(request: SfxMetricsRequest): Promise<readonly SfxMetricsEntry[]>
  {
    this.metricsRequests.push(request);

    return Promise.resolve(this.metrics);
  }

  renderExport(_request: RenderExportRequest): Promise<RenderExportResult>
  {
    return Promise.resolve({
      format: "ogg",
      mimeType: "audio/ogg",
      dataBase64: "T2dnUw==",
      bytes: 4,
      frames: 0,
      integratedLufs: null,
      truePeakDb: null,
      steadyState: true,
      policy: "steady-state",
    });
  }
}
