import { WEB_ENGINE_READY_TIMEOUT_MS } from "@/Infrastructure/Native/Mock/Config/WebAudioEngineConfig";
import type { WebAudioEngineCallbacks } from "@/Infrastructure/Native/Mock/Interfaces/WebAudioEngineCallbacks";
import type { WebAudioEnginePendingMessage } from "@/Infrastructure/Native/Mock/Interfaces/WebAudioEnginePendingMessage";

import { WebEngineTelemetryDecoder } from "./WebEngineTelemetryDecoder";
import { WebPackFileLoader } from "./WebPackFileLoader";
import { WebSoundFontLoader } from "./WebSoundFontLoader";

export class WebAudioEngineSession
{
  private readonly callbacks: WebAudioEngineCallbacks;
  private readonly pending: WebAudioEnginePendingMessage[] = [];
  private readonly soundFonts = new WebSoundFontLoader();
  private readonly packFiles: WebPackFileLoader;
  private sequence: Promise<void> = Promise.resolve();
  private context: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private preparation: Promise<void> | null = null;
  private ready = false;
  private unavailable = false;
  private loop: { readonly start: number; readonly end: number } | null = null;

  constructor(callbacks: WebAudioEngineCallbacks)
  {
    this.callbacks = callbacks;
    this.packFiles = new WebPackFileLoader(callbacks.projectSample);
  }

  get isReady(): boolean
  {
    return this.ready;
  }

  get isUnavailable(): boolean
  {
    return this.unavailable;
  }

  prepare(): Promise<void>
  {
    this.preparation ??= this.load();

    return this.preparation;
  }

  postPlan(json: string): void
  {
    this.enqueue("plan", json);
  }

  postDiff(json: string): void
  {
    this.enqueue("diff", json);
  }

  play(): void
  {
    void this.context?.resume();
    this.post({ type: "play" });
  }

  pause(): void
  {
    this.post({ type: "pause" });
  }

  stop(): void
  {
    this.post({ type: "stop" });
  }

  seek(frame: number): void
  {
    this.post({ type: "seek", frame });
  }

  setLoop(range: { readonly start: number; readonly end: number } | null): void
  {
    this.loop = range;
    this.post({ type: "loop", range });
  }

  private enqueue(type: "plan" | "diff", json: string): void
  {
    this.sequence = this.sequence.then(async () => {
      try {
        await this.postContent(json);
      } catch (error) {
        this.callbacks.onError(error instanceof Error ? error.message : String(error));

        return;
      }

      this.postOrQueue(type, json);
    });
  }

  private async postContent(json: string): Promise<void>
  {
    const banks = await this.soundFonts.missing(json);
    const files = await this.packFiles.missing(json);

    if (banks.length === 0 && files.length === 0) {
      return;
    }

    await this.prepare();

    const node = this.node;

    if (node === null) {
      throw new Error("the audio worklet is not available");
    }

    for (const bank of banks) {
      node.port.postMessage({ type: "soundfont", path: bank.path, bytes: bank.bytes }, [bank.bytes]);
    }

    for (const file of files) {
      node.port.postMessage({ type: "packFile", path: file.path, bytes: file.bytes }, [file.bytes]);
    }

    this.soundFonts.delivered(banks.map((bank) => bank.path));
    this.packFiles.delivered(files.map((file) => file.path));
  }

  private postOrQueue(type: "plan" | "diff", json: string): void
  {
    if (this.unavailable) {
      return;
    }

    if (this.ready) {
      this.post({ type, json });

      return;
    }

    this.pending.push({ type, json });
    void this.prepare();
  }

  private post(message: unknown): void
  {
    this.node?.port.postMessage(message);
  }

  private async load(): Promise<void>
  {
    try {
      if (typeof AudioContext === "undefined") {
        throw new Error("AudioWorklet is not available in this browser");
      }

      const context = new AudioContext();

      this.context = context;
      await context.audioWorklet.addModule("/dsp-worklet.js");

      const response = await fetch("/dsp-engine.wasm");

      if (!response.ok) {
        throw new Error(`wasm artifact missing (${response.status})`);
      }

      const bytes = await response.arrayBuffer();

      const node = new AudioWorkletNode(context, "nodaw-engine", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });

      this.node = node;

      node.port.onmessage = (event: MessageEvent) => {
        this.handleMessage(event.data);
      };

      node.connect(context.destination);

      const ready = new Promise<boolean>((resolve) => {
        this.resolveReady = resolve;
      });

      node.port.postMessage({ type: "wasm", bytes }, [bytes]);

      const becameReady = await Promise.race([
        ready,
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), WEB_ENGINE_READY_TIMEOUT_MS)),
      ]);

      if (!becameReady) {
        throw new Error("the wasm engine did not become ready");
      }
    } catch (error) {
      this.unavailable = true;
      this.ready = false;
      this.node?.disconnect();
      this.node = null;
      this.callbacks.onError(error instanceof Error ? error.message : String(error));
    }
  }

  private resolveReady: ((ready: boolean) => void) | null = null;

  private handleMessage(message: unknown): void
  {
    if (typeof message !== "object" || message === null) {
      return;
    }

    const record = message as Record<string, unknown>;

    switch (record["type"]) {
      case "ready": {
        this.ready = true;
        this.resolveReady?.(true);
        this.resolveReady = null;

        for (const queued of this.pending.splice(0)) {
          this.post({ type: queued.type, json: queued.json });
        }

        if (this.loop !== null) {
          this.post({ type: "loop", range: this.loop });
        }

        break;
      }

      case "telemetry": {
        const telemetry = WebEngineTelemetryDecoder.decode(record);

        if (telemetry !== null) {
          this.callbacks.onTelemetry(telemetry);
        }

        break;
      }

      case "error": {
        if (!this.ready) {
          this.resolveReady?.(false);
          this.resolveReady = null;
        }

        this.callbacks.onError(String(record["message"]));
        break;
      }
    }
  }
}
