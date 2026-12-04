import type { PlaybackQuality } from "@/Application/Audio/Interfaces/PlaybackQuality";
import type { AudioDeviceInfo } from "@/Application/Ports/Interfaces/AudioDeviceInfo";
import type { EngineSpectrumTap } from "@/Application/Ports/Interfaces/EngineSpectrumTap";
import type { EngineStatus } from "@/Application/Ports/Interfaces/EngineStatus";
import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";
import type { ProjectSampleAsset } from "@/Application/Ports/Interfaces/ProjectSampleAsset";
import type { RefusedProjectSample } from "@/Application/Ports/Interfaces/RefusedProjectSample";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import { WEB_ENGINE_BUFFER_FRAMES } from "../Config/WebAudioEngineConfig";
import type { MockNativeBridge } from "../Models/MockNativeBridge";
import { MockSampleCheck } from "../Models/MockSampleCheck";
import { WebAudioEngineSession } from "../Models/WebAudioEngineSession";

const SAMPLE_RATE = 48_000;
const TICK_MS = 100;

function statusOf(bridge: MockNativeBridge): EngineStatus
{
  const ready = bridge.engineSession?.isReady === true;
  let detail = "wasm engine (dev:web)";

  if (!ready) {
    detail = "timing-only mock";

    if (bridge.engineAudioError !== null) {
      detail = `${detail} — wasm engine unavailable: ${bridge.engineAudioError}`;
    }
  }

  return {
    state: bridge.enginePlan === null ? "stopped" : "ready",
    detail,
    channel: ready ? "wasm" : "mock",
    sampleRate: SAMPLE_RATE,
    bufferFrames: ready ? WEB_ENGINE_BUFFER_FRAMES : bridge.engineBufferFrames,
    playing: bridge.enginePlaying,
    positionFrames: Math.round(bridge.enginePosition),
    loopStart: bridge.engineLoop?.start ?? null,
    loopEnd: bridge.engineLoop?.end ?? null,
    xruns: bridge.engineXruns,
    pendingUpdates: 0,
    hasPlan: bridge.enginePlan !== null,
    deviceId: bridge.engineDeviceId,
    generation: bridge.engineGeneration,
    droppedUpdates: 0,
    leakedReclaims: 0,
  };
}

function emitTelemetry(bridge: MockNativeBridge, telemetry: EngineTelemetry): void
{
  for (const listener of bridge.engineTelemetryListeners) {
    listener(telemetry);
  }
}

function ensureSession(bridge: MockNativeBridge): void
{
  if (bridge.engineSession !== null) {
    return;
  }

  bridge.engineSession = new WebAudioEngineSession({
    onTelemetry: (telemetry) => {
      bridge.enginePosition = telemetry.frame;
      bridge.enginePlaying = telemetry.playing;
      emitTelemetry(bridge, telemetry);
    },
    onError: (message) => {
      bridge.engineAudioError = message;
    },
    projectSample: (name) => bridge.projectSamples.get(name),
  });
}

function ensureTicker(bridge: MockNativeBridge): void
{
  if (bridge.engineTicker !== null) {
    return;
  }

  bridge.engineTicker = setInterval(() => {
    if (bridge.engineSession?.isReady !== true) {
      if (bridge.enginePlaying) {
        bridge.enginePosition += SAMPLE_RATE * TICK_MS / 1000;

        if (bridge.engineLoop !== null && bridge.enginePosition >= bridge.engineLoop.end) {
          bridge.enginePosition = bridge.engineLoop.start;
        }
      }

      if (bridge.engineTelemetryListeners.size > 0) {
        emitTelemetry(bridge, {
          frame: Math.round(bridge.enginePosition),
          playing: bridge.enginePlaying,
          xruns: bridge.engineXruns,
          deviceOk: true,
          callbackMicros: 0,
          meters: [],
          rms: [],
          plugins: [],
          load: null,
          trackLoad: [],
          gainReduction: [],
          realtime: null,
          spectrum: null,
        });
      }
    }
  }, TICK_MS);
}

export const engineMockMethods = {
  playbackLoadPlan(this: MockNativeBridge, plan: unknown): Promise<void>
  {
    this.calls.push("playbackLoadPlan");
    this.enginePlan = plan;
    this.enginePlaying = false;
    this.enginePosition = 0;
    this.engineLoop = null;
    this.engineGeneration += 1;
    ensureTicker(this);
    ensureSession(this);
    this.engineSession?.postPlan(JSON.stringify(plan));

    return Promise.resolve();
  },

  playbackApplyDiff(this: MockNativeBridge, diff: unknown): Promise<void>
  {
    this.calls.push("playbackApplyDiff");
    const record = diff as { readonly kind?: string; readonly plan?: unknown };

    if (record.kind === "replacePlan") {
      this.enginePlan = record.plan;
    }

    ensureSession(this);
    this.engineSession?.postDiff(JSON.stringify(diff));

    return Promise.resolve();
  },

  playbackApplyDiffs(this: MockNativeBridge, diffs: readonly unknown[]): Promise<void>
  {
    for (const diff of diffs) {
      this.calls.push("playbackApplyDiff");
      const record = diff as { readonly kind?: string; readonly plan?: unknown };

      if (record.kind === "replacePlan") {
        this.enginePlan = record.plan;
      }
    }

    ensureSession(this);

    for (const diff of diffs) {
      this.engineSession?.postDiff(JSON.stringify(diff));
    }

    return Promise.resolve();
  },

  playbackPlay(this: MockNativeBridge): Promise<void>
  {
    this.calls.push("playbackPlay");
    this.enginePlaying = true;
    ensureTicker(this);
    ensureSession(this);
    this.engineSession?.play();

    return Promise.resolve();
  },

  playbackPause(this: MockNativeBridge): Promise<void>
  {
    this.calls.push("playbackPause");
    this.enginePlaying = false;
    this.engineSession?.pause();

    return Promise.resolve();
  },

  playbackStop(this: MockNativeBridge): Promise<void>
  {
    this.calls.push("playbackStop");
    this.enginePlaying = false;
    this.enginePosition = 0;
    this.engineSession?.stop();

    return Promise.resolve();
  },

  playbackSeek(this: MockNativeBridge, frame: number): Promise<void>
  {
    this.calls.push("playbackSeek");
    this.enginePosition = frame;
    this.engineSession?.seek(frame);

    return Promise.resolve();
  },

  playbackPreviewNote(this: MockNativeBridge): Promise<void>
  {
    this.calls.push("playbackPreviewNote");

    return Promise.resolve();
  },

  playbackSetLoop(this: MockNativeBridge, range: { readonly start: number; readonly end: number } | null): Promise<void>
  {
    this.calls.push("playbackSetLoop");
    this.engineLoop = range;
    this.engineSession?.setLoop(range);

    return Promise.resolve();
  },

  playbackListDevices(this: MockNativeBridge): Promise<readonly AudioDeviceInfo[]>
  {
    this.calls.push("playbackListDevices");

    return Promise.resolve([
      { id: "mock-output", name: "Browser output", isDefault: this.engineDeviceId === null },
    ]);
  },

  playbackSetDevice(this: MockNativeBridge, deviceId: string | null): Promise<void>
  {
    this.calls.push("playbackSetDevice");
    this.engineDeviceId = deviceId;

    return Promise.resolve();
  },

  playbackSetBuffer(this: MockNativeBridge, frames: number): Promise<void>
  {
    this.calls.push("playbackSetBuffer");
    this.engineBufferFrames = frames;

    return Promise.resolve();
  },

  playbackSetQuality(this: MockNativeBridge, _quality: PlaybackQuality): Promise<void>
  {
    this.calls.push("playbackSetQuality");

    return Promise.resolve();
  },

  playbackSetSpectrumTap(this: MockNativeBridge, _tap: EngineSpectrumTap | null): Promise<void>
  {
    this.calls.push("playbackSetSpectrumTap");

    return Promise.resolve();
  },

  playbackStatus(this: MockNativeBridge): Promise<EngineStatus>
  {
    this.calls.push("playbackStatus");

    return Promise.resolve(statusOf(this));
  },

  registerProjectSamples(this: MockNativeBridge, samples: readonly ProjectSampleAsset[]): Promise<readonly RefusedProjectSample[]>
  {
    this.calls.push("registerProjectSamples");

    const refused: RefusedProjectSample[] = [];

    for (const sample of samples) {
      const bytes = Base64Bytes.decode(sample.base64);
      const reason = MockSampleCheck.refusal(sample.name, bytes);

      if (reason === null) {
        this.projectSamples.set(sample.name, bytes);
      } else {
        refused.push({ name: sample.name, reason });
      }
    }

    return Promise.resolve(refused);
  },

  releaseProjectSamples(this: MockNativeBridge, names: readonly string[]): Promise<void>
  {
    this.calls.push("releaseProjectSamples");

    for (const name of names) {
      this.projectSamples.delete(name);
    }

    return Promise.resolve();
  },

  listenForEngineTelemetry(this: MockNativeBridge, listener: (telemetry: EngineTelemetry) => void): Promise<() => void>
  {
    this.calls.push("listenForEngineTelemetry");
    this.engineTelemetryListeners.add(listener);
    ensureTicker(this);

    return Promise.resolve(() => {
      this.engineTelemetryListeners.delete(listener);

      if (this.engineTelemetryListeners.size === 0 && this.engineTicker !== null) {
        clearInterval(this.engineTicker);
        this.engineTicker = null;
      }
    });
  },
};
