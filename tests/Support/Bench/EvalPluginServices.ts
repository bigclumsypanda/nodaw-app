import { readFileSync } from "node:fs";

import type { PluginToolServices } from "@/Application/Plugins/Interfaces/PluginToolServices";
import { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginIndexBuilder } from "@/Application/Plugins/Models/PluginIndexBuilder";
import { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import type { CapturedPluginSound } from "@/Application/Ports/Interfaces/CapturedPluginSound";
import type { PluginCaptureRequest, PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { PluginScanReport } from "@/Application/Ports/Interfaces/PluginScanReport";
import type { PluginMacroProbe, PluginMacroProbeResult } from "@/Application/Ports/Interfaces/PluginSoundMeasure";

export class EvalPluginServices
{
  static load(file: string): PluginToolServices
  {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as PluginScanReport | PluginScanReport[];

    return EvalPluginServices.fromReports(Array.isArray(parsed) ? parsed : [parsed]);
  }

  static fromReports(reports: readonly PluginScanReport[]): PluginToolServices
  {
    const built = PluginIndexBuilder.build(reports);
    const index = new PluginIndex();
    const catalog = new PluginCatalog();

    index.replace(built.plugins, built.presets);

    catalog.replace(
      built.plugins.filter((plugin) => plugin.status === "ok").map((plugin) => ({
        id: plugin.id,
        name: plugin.name,
        vendor: plugin.vendor,
        version: plugin.version,
        format: plugin.format,
        file: plugin.path,
        kind: plugin.kind,
      })),
    );

    const host = EvalPluginServices.host(reports);

    return { catalog, index, host, library: new PluginSoundLibrary(null, host) };
  }

  private static host(reports: readonly PluginScanReport[]): PluginHostPort
  {
    const unavailable = (): Promise<never> => Promise.reject(new Error("the eval hosts no plugins"));

    const capture = (request: PluginCaptureRequest): Promise<CapturedPluginSound> => {
      const listed = reports.flatMap((report) => report.plugins).find((plugin) => plugin.id === request.pluginId)?.params ?? [];
      const read = Object.entries(request.texts ?? {}).map(([id, text]) => [Number(id), Number.parseFloat(text)] as const);
      const values = new Map<number, number>([...Object.entries(request.params ?? {}).map(([id, value]) => [Number(id), value] as const), ...read.filter(([, value]) => Number.isFinite(value))]);
      const infos = listed.map((info) => ({ ...info, value: values.get(info.id) ?? info.default, valueText: String(values.get(info.id) ?? info.default) }));
      const unread = read.filter(([, value]) => !Number.isFinite(value)).map(([id]) => id);

      return Promise.resolve({ stateSha256: null, stateBase64: null, params: infos.map((info) => ({ id: info.id, value: info.value })), infos, pages: [], unread });
    };

    const audibility = (_source: unknown, probes: readonly PluginMacroProbe[]): Promise<readonly PluginMacroProbeResult[]> =>
      Promise.resolve(probes.map((probe) => ({ id: probe.id, differenceDb: 6, audible: true })));

    return {
      registerPluginStates: () => Promise.resolve(),
      capturePluginSound: capture,
      freezeTrack: unavailable,
      pluginScanReports: () => Promise.resolve(reports),
      describePluginSound: unavailable,
      describePluginEffect: unavailable,
      cancelPluginMeasure: () => Promise.resolve(),
      pluginLocations: () => Promise.resolve([]),
      pickPluginFolder: () => Promise.resolve(null),
      pluginFolders: () => Promise.resolve([]),
      grantAssistantPluginFolder: (path: string) => Promise.resolve(path),
      removePluginFolder: () => Promise.resolve(),
      retryBlockedPlugin: () => Promise.resolve(),
      openPluginEditor: unavailable,
      closePluginEditor: () => Promise.resolve(),
      capturePluginLive: unavailable,
      reloadPlugin: () => Promise.resolve(),
      setPluginSettle: () => Promise.resolve(),
      pluginKeyswitches: () => Promise.resolve([]),
      keepLibraryState: () => Promise.resolve(),
      loadLibraryState: () => Promise.reject(new Error("the eval keeps no library")),
      pruneLibraryStates: () => Promise.resolve(),
      pickSfzLibrary: () => Promise.resolve(null),
      snapshotPluginLive: unavailable,
      addSfzLibrary: () => Promise.reject(new Error("the eval keeps no library")),
      listenForPluginEvents: () => Promise.resolve(() => undefined),
      pluginMacroAudibility: audibility,
    };
  }
}
