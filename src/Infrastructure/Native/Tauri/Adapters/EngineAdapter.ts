import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { AudioDeviceInfo } from "@/Application/Ports/Interfaces/AudioDeviceInfo";
import type { EnginePort } from "@/Application/Ports/Interfaces/EnginePort";
import type { EngineStatus } from "@/Application/Ports/Interfaces/EngineStatus";
import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";
import type { RefusedProjectSample } from "@/Application/Ports/Interfaces/RefusedProjectSample";

import { ENGINE_TELEMETRY_EVENT } from "../Config/EngineTelemetryConfig";
import { EngineTelemetryWire } from "../Models/EngineTelemetryWire";

export class EngineAdapter
{
  static create(): EnginePort
  {
    return {
      async playbackLoadPlan(plan): Promise<void>
      {
        try {
          await invoke("playback.load_plan", { request: { plan } });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async playbackApplyDiff(diff): Promise<void>
      {
        try {
          await invoke("playback.apply_diff", { request: { diff } });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async playbackApplyDiffs(diffs): Promise<void>
      {
        try {
          await invoke("playback.apply_diffs", { request: { diffs } });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async playbackPlay(): Promise<void>
      {
        await EngineAdapter.call("playback.play");
      },

      async playbackPause(): Promise<void>
      {
        await EngineAdapter.call("playback.pause");
      },

      async playbackStop(): Promise<void>
      {
        await EngineAdapter.call("playback.stop");
      },

      async playbackSeek(frame): Promise<void>
      {
        await EngineAdapter.call("playback.seek", { request: { frame } });
      },

      async playbackPreviewNote(note): Promise<void>
      {
        await EngineAdapter.call("playback.preview_note", { request: note });
      },

      async playbackSetLoop(range): Promise<void>
      {
        await EngineAdapter.call("playback.set_loop", {
          request: range === null ? { start: null, end: null } : { start: range.start, end: range.end },
        });
      },

      async playbackSetBuffer(frames): Promise<void>
      {
        await EngineAdapter.call("playback.set_buffer", { request: { frames } });
      },

      async playbackSetQuality(quality): Promise<void>
      {
        await EngineAdapter.call("playback.set_quality", { request: { quality } });
      },

      async playbackSetSpectrumTap(tap): Promise<void>
      {
        await EngineAdapter.call("playback.set_spectrum_tap", { request: { tap } });
      },

      async playbackListDevices(): Promise<readonly AudioDeviceInfo[]>
      {
        try {
          return await invoke<AudioDeviceInfo[]>("playback.list_devices");
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async playbackSetDevice(deviceId): Promise<void>
      {
        await EngineAdapter.call("playback.set_device", { request: { deviceId } });
      },

      async playbackStatus(): Promise<EngineStatus>
      {
        try {
          return await invoke<EngineStatus>("playback.status");
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async registerProjectSamples(samples): Promise<readonly RefusedProjectSample[]>
      {
        return await EngineAdapter.call<RefusedProjectSample[]>("engine.register_project_samples", { request: { samples } });
      },

      async releaseProjectSamples(names): Promise<void>
      {
        await EngineAdapter.call("engine.release_project_samples", { request: { names } });
      },

      async listenForEngineTelemetry(listener): Promise<() => void>
      {
        return listen<unknown>(ENGINE_TELEMETRY_EVENT, (event) => {
          const telemetry: EngineTelemetry | null = EngineTelemetryWire.decode(event.payload);

          if (telemetry !== null) {
            listener(telemetry);
          }
        });
      },
    };
  }

  private static async call<T = void>(command: string, arguments_?: Record<string, unknown>): Promise<T>
  {
    try {
      return await invoke<T>(command, arguments_);
    } catch (error) {
      throw NativeErrorMapper.fromPayload(error);
    }
  }
}
