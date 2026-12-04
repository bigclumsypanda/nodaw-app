import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { CapturedPluginSound } from "@/Application/Ports/Interfaces/CapturedPluginSound";
import type { LivePluginCapture } from "@/Application/Ports/Interfaces/LivePluginCapture";
import type { LivePluginSnapshot } from "@/Application/Ports/Interfaces/LivePluginSnapshot";
import type { PluginHostEvent } from "@/Application/Ports/Interfaces/PluginHostEvent";
import type { FrozenTrackResult, PluginCaptureRequest, PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { PluginKeyswitch } from "@/Application/Ports/Interfaces/PluginKeyswitch";
import type { PluginScanReport } from "@/Application/Ports/Interfaces/PluginScanReport";
import type { PluginEffectDescriptors, PluginMacroProbe, PluginMacroProbeResult, PluginSoundDescriptors, PluginSoundSource } from "@/Application/Ports/Interfaces/PluginSoundMeasure";
import type { SfizzLibrarySounds } from "@/Application/Ports/Interfaces/SfizzLibrarySounds";
import { PLUGIN_EVENT } from "../Config/PluginHostConfig";

export class PluginHostAdapter
{
  static create(): PluginHostPort
  {
    return {
      async registerPluginStates(states, replace): Promise<void>
      {
        await PluginHostAdapter.call<void>("plugins.register_states", { request: { states, replace } });
      },

      capturePluginSound(request: PluginCaptureRequest): Promise<CapturedPluginSound>
      {
        return PluginHostAdapter.call<CapturedPluginSound>("plugins.capture_sound", { request });
      },

      freezeTrack(plan: RenderPlan, trackId: string, prepared?: string | null): Promise<FrozenTrackResult>
      {
        return PluginHostAdapter.call<FrozenTrackResult>("plugins.freeze_track", { request: { plan, trackId, ...(prepared == null ? {} : { prepared }) } });
      },

      async pluginScanReports(): Promise<readonly PluginScanReport[]>
      {
        return (await PluginHostAdapter.call<{ readonly reports: readonly PluginScanReport[] }>("plugins.scan_reports")).reports;
      },

      pluginLocations: () => PluginHostAdapter.call<readonly { readonly path: string; readonly exists: boolean }[]>("plugins.locations"),
      pickPluginFolder: () => PluginHostAdapter.call<string | null>("plugins.pick_folder"),
      pluginFolders: () => PluginHostAdapter.call<readonly string[]>("plugins.folders"),
      grantAssistantPluginFolder: (path: string) => PluginHostAdapter.call<string>("plugins.grant_assistant_folder", { request: { path } }),
      removePluginFolder: (path: string) => PluginHostAdapter.call<void>("plugins.remove_folder", { request: { path } }),
      retryBlockedPlugin: (path: string) => PluginHostAdapter.call<void>("plugins.retry_blocked", { request: { path } }),
      openPluginEditor: (node: string, title: string) => PluginHostAdapter.call<boolean>("plugins.open_editor", { request: { node, title } }),
      closePluginEditor: (node: string) => PluginHostAdapter.call<void>("plugins.close_editor", { request: { node } }),
      reloadPlugin: (pluginId: string) => PluginHostAdapter.call<void>("plugins.reload", { request: { pluginId } }),
      setPluginSettle: (settings) => PluginHostAdapter.call<void>("plugins.set_settle", { request: { settings } }),
      pluginKeyswitches: (sound, node) => PluginHostAdapter.call<readonly PluginKeyswitch[]>("plugins.keyswitches", { request: { sound, node } }),
      keepLibraryState: (sha256) => PluginHostAdapter.call<void>("plugins.library_keep", { request: { sha256 } }),
      loadLibraryState: async (sha256) => (await PluginHostAdapter.call<{ readonly base64: string }>("plugins.library_load", { request: { sha256 } })).base64,
      pruneLibraryStates: (keep) => PluginHostAdapter.call<void>("plugins.library_prune", { request: { keep } }),
      pickSfzLibrary: (kind) => PluginHostAdapter.call<string | null>("plugins.library_pick_sfz", { request: { kind } }),
      addSfzLibrary: (source, origin) => PluginHostAdapter.call<SfizzLibrarySounds>("plugins.library_add_sfz", { request: { source, assistant: origin === "assistant" } }),
      capturePluginLive: (node: string, closing?: boolean) => PluginHostAdapter.call<LivePluginCapture>("plugins.capture_live", { request: { node, closing: closing === true } }),
      snapshotPluginLive: (node: string) => PluginHostAdapter.call<LivePluginSnapshot>("plugins.snapshot_live", { request: { node } }),

      listenForPluginEvents: (listener: (event: PluginHostEvent) => void): Promise<() => void> =>
        listen<unknown>(PLUGIN_EVENT, (event) => {
          const decoded = PluginHostAdapter.event(event.payload);

          if (decoded !== null) {
            listener(decoded);
          }
        }),

      describePluginSound(source: PluginSoundSource, job: number): Promise<PluginSoundDescriptors>
      {
        return PluginHostAdapter.call<PluginSoundDescriptors>("plugins.describe_sound", { request: { source, job } });
      },

      describePluginEffect(source: PluginSoundSource, job: number): Promise<PluginEffectDescriptors>
      {
        return PluginHostAdapter.call<PluginEffectDescriptors>("plugins.describe_effect", { request: { source, job } });
      },

      cancelPluginMeasure(job: number): Promise<void>
      {
        return PluginHostAdapter.call<void>("plugins.cancel_measure", { request: { job } });
      },

      pluginMacroAudibility(source: PluginSoundSource, probes: readonly PluginMacroProbe[]): Promise<readonly PluginMacroProbeResult[]>
      {
        return PluginHostAdapter.call<readonly PluginMacroProbeResult[]>("plugins.macro_audibility", { request: { source, probes } });
      },
    };
  }

  private static event(payload: unknown): PluginHostEvent | null
  {
    if (typeof payload !== "object" || payload === null) {
      return null;
    }

    const record = payload as Readonly<Record<string, unknown>>;

    if ((record["kind"] === "edited" || record["kind"] === "editorClosed") && typeof record["node"] === "string") {
      return { kind: record["kind"], node: record["node"] };
    }

    if ((record["kind"] === "scanProgress" || record["kind"] === "sfzProgress") && typeof record["done"] === "number" && typeof record["total"] === "number") {
      return { kind: record["kind"], done: record["done"], total: record["total"] };
    }

    const stage = record["stage"];

    if (record["kind"] === "starting" && typeof record["node"] === "string" && typeof record["plugin"] === "string" && (stage === "launching" || stage === "restoring" || stage === "ready")) {
      return { kind: "starting", node: record["node"], plugin: record["plugin"], name: typeof record["name"] === "string" ? record["name"] : null, stage };
    }

    return null;
  }

  private static async call<T>(command: string, args: Record<string, unknown> = {}): Promise<T>
  {
    try {
      return await invoke<T>(command, args);
    } catch (error) {
      throw NativeErrorMapper.fromPayload(error);
    }
  }
}
