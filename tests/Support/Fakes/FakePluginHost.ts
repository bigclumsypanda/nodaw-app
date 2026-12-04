import type { CapturedPluginSound } from "@/Application/Ports/Interfaces/CapturedPluginSound";
import type { LivePluginCapture } from "@/Application/Ports/Interfaces/LivePluginCapture";
import type { LivePluginSnapshot } from "@/Application/Ports/Interfaces/LivePluginSnapshot";
import type { PluginHostEvent } from "@/Application/Ports/Interfaces/PluginHostEvent";
import type { PluginCaptureRequest, PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { PluginKeyswitch } from "@/Application/Ports/Interfaces/PluginKeyswitch";
import type { PluginScanReport } from "@/Application/Ports/Interfaces/PluginScanReport";
import type { PluginMacroProbe, PluginMacroProbeResult } from "@/Application/Ports/Interfaces/PluginSoundMeasure";
import type { SfizzLibrarySounds } from "@/Application/Ports/Interfaces/SfizzLibrarySounds";

export class FakePluginHost implements PluginHostPort
{
  reports: PluginScanReport[] = [];
  live: LivePluginCapture | null = null;
  snapshots: LivePluginSnapshot[] = [];
  keyswitches: readonly PluginKeyswitch[] = [];
  readonly library = new Map<string, string>();
  sfzSounds: SfizzLibrarySounds | null = null;
  pendingScans = false;
  readonly calls: string[] = [];
  folders: string[] = [];
  private finish: (() => void) | null = null;

  pluginScanReports(): Promise<readonly PluginScanReport[]>
  {
    this.calls.push(`scan:${this.folders.join(",")}`);

    if (!this.pendingScans) {
      return Promise.resolve(this.reports);
    }

    return new Promise((resolve) => {
      this.finish = () => resolve(this.reports);
    });
  }

  finishScan(): void
  {
    this.finish?.();
    this.finish = null;
  }

  pluginLocations(): Promise<readonly { readonly path: string; readonly exists: boolean }[]>
  {
    return Promise.resolve([{ path: "/usr/lib/clap", exists: true }]);
  }

  pickPluginFolder(): Promise<string | null>
  {
    if (!this.folders.includes("/home/user/plugins")) {
      this.folders.push("/home/user/plugins");
    }

    return Promise.resolve("/home/user/plugins");
  }

  pluginFolders(): Promise<readonly string[]>
  {
    return Promise.resolve([...this.folders]);
  }

  grantAssistantPluginFolder(path: string): Promise<string>
  {
    if (!this.folders.includes(path)) {
      this.folders.push(path);
    }

    return Promise.resolve(path);
  }

  removePluginFolder(path: string): Promise<void>
  {
    this.folders = this.folders.filter((folder) => folder !== path);

    return Promise.resolve();
  }

  retryBlockedPlugin(path: string): Promise<void>
  {
    this.calls.push(`retry:${path}`);

    return Promise.resolve();
  }

  openPluginEditor(node: string): Promise<boolean>
  {
    this.calls.push(`open:${node}`);

    return Promise.resolve(true);
  }

  closePluginEditor(node: string): Promise<void>
  {
    this.calls.push(`close:${node}`);

    return Promise.resolve();
  }

  capturePluginLive(node: string, closing = false): Promise<LivePluginCapture>
  {
    this.calls.push(closing ? `capture:${node}:closing` : `capture:${node}`);

    return this.live === null ? Promise.reject(new Error("no capture")) : Promise.resolve(this.live);
  }

  snapshotPluginLive(node: string): Promise<LivePluginSnapshot>
  {
    this.calls.push(`snapshot:${node}`);

    const snapshot = this.snapshots.shift();

    return snapshot === undefined ? Promise.reject(new Error("no plugin plays there")) : Promise.resolve(snapshot);
  }

  reloadPlugin(pluginId: string): Promise<void>
  {
    this.calls.push(`reload:${pluginId}`);

    return Promise.resolve();
  }

  setPluginSettle(settings: Readonly<Record<string, "off" | number>>): Promise<void>
  {
    this.calls.push(`settle:${JSON.stringify(settings)}`);

    return Promise.resolve();
  }

  pluginKeyswitches(sound: PluginCaptureRequest, node: string | null): Promise<readonly PluginKeyswitch[]>
  {
    this.calls.push(`keyswitches:${sound.pluginId}:${node ?? ""}`);

    return Promise.resolve(this.keyswitches);
  }

  keepLibraryState(sha256: string): Promise<void>
  {
    this.calls.push(`keep:${sha256}`);
    this.library.set(sha256, "AAAA");

    return Promise.resolve();
  }

  loadLibraryState(sha256: string): Promise<string>
  {
    this.calls.push(`load:${sha256}`);

    const base64 = this.library.get(sha256);

    return base64 === undefined ? Promise.reject(new Error("not in the library")) : Promise.resolve(base64);
  }

  pruneLibraryStates(keep: readonly string[]): Promise<void>
  {
    this.calls.push(`prune:${keep.join(",")}`);

    for (const sha256 of [...this.library.keys()]) {
      if (!keep.includes(sha256)) {
        this.library.delete(sha256);
      }
    }

    return Promise.resolve();
  }

  pickSfzLibrary(kind: "folder" | "file"): Promise<string | null>
  {
    this.calls.push(`pickSfz:${kind}`);

    return Promise.resolve(this.sfzSounds === null ? null : `/picked/${this.sfzSounds.library}`);
  }

  addSfzLibrary(source: string, origin: "picked" | "assistant"): Promise<SfizzLibrarySounds>
  {
    this.calls.push(origin === "picked" ? `addSfz:${source}` : `addSfz:${origin}:${source}`);

    if (this.sfzSounds === null) {
      return Promise.reject(new Error("no SFZ instruments"));
    }

    for (const sound of this.sfzSounds.sounds) {
      this.library.set(sound.stateSha256, "AAAA");
    }

    return Promise.resolve(this.sfzSounds);
  }

  listenForPluginEvents(_listener: (event: PluginHostEvent) => void): Promise<() => void>
  {
    return Promise.resolve(() => undefined);
  }

  registerPluginStates(): Promise<void>
  {
    return Promise.resolve();
  }

  capturePluginSound(): Promise<CapturedPluginSound>
  {
    const infos = this.reports.flatMap((report) => report.plugins).flatMap((plugin) => plugin.params);

    return Promise.resolve({ stateSha256: null, stateBase64: null, params: infos.map((info) => ({ id: info.id, value: info.value })), infos });
  }

  freezeTrack(): never
  {
    throw new Error("unused");
  }

  describePluginSound(): never
  {
    throw new Error("unused");
  }

  describePluginEffect(): never
  {
    throw new Error("unused");
  }

  cancelPluginMeasure(): Promise<void>
  {
    return Promise.resolve();
  }

  pluginMacroAudibility(_source: unknown, probes: readonly PluginMacroProbe[]): Promise<readonly PluginMacroProbeResult[]>
  {
    return Promise.resolve(probes.map((probe) => ({ id: probe.id, differenceDb: 6, audible: true })));
  }
}
