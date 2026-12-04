import { afterEach, describe, expect, it } from "vitest";

import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";
import { WebAudioEngineSession } from "@/Infrastructure/Native/Mock/Models/WebAudioEngineSession";

interface PostedMessage
{
  readonly type: string;
  readonly json?: string;
  readonly frame?: number;
  readonly path?: string;
}

class FakePort
{
  onmessage: ((event: { readonly data: unknown }) => void) | null = null;
  readonly posted: PostedMessage[] = [];

  postMessage(message: PostedMessage): void
  {
    this.posted.push(message);

    if (message.type === "wasm") {
      queueMicrotask(() => this.onmessage?.({ data: { type: "ready", planVersion: 1 } }));
    }
  }

  emit(data: unknown): void
  {
    this.onmessage?.({ data });
  }
}

class FakeNode
{
  static latest: FakeNode | null = null;
  readonly port = new FakePort();

  constructor()
  {
    FakeNode.latest = this;
  }

  connect(): void
  {}

  disconnect(): void
  {}
}

class FakeContext
{
  static latest: FakeContext | null = null;
  readonly audioWorklet = { addModule: (): Promise<void> => Promise.resolve() };
  readonly destination = {};
  resumed = false;

  constructor()
  {
    FakeContext.latest = this;
  }

  resume(): Promise<void>
  {
    this.resumed = true;

    return Promise.resolve();
  }
}

const originals = {
  AudioContext: (globalThis as Record<string, unknown>)["AudioContext"],
  AudioWorkletNode: (globalThis as Record<string, unknown>)["AudioWorkletNode"],
  fetch: (globalThis as Record<string, unknown>)["fetch"],
};

afterEach(() => {
  (globalThis as Record<string, unknown>)["AudioContext"] = originals.AudioContext;
  (globalThis as Record<string, unknown>)["AudioWorkletNode"] = originals.AudioWorkletNode;
  (globalThis as Record<string, unknown>)["fetch"] = originals.fetch;
  FakeNode.latest = null;
  FakeContext.latest = null;
});

function settle(): Promise<void>
{
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function installBrowser(): void
{
  (globalThis as Record<string, unknown>)["AudioContext"] = FakeContext;
  (globalThis as Record<string, unknown>)["AudioWorkletNode"] = FakeNode;
  (globalThis as Record<string, unknown>)["fetch"] = (): Promise<Response> => Promise.resolve(new Response(new ArrayBuffer(16), { status: 200 }));
}

describe("WebAudioEngineSession", () => {
  it("loads the worklet, flushes queued messages and forwards telemetry", async () => {
    installBrowser();
    const telemetry: EngineTelemetry[] = [];
    const errors: string[] = [];

    const session = new WebAudioEngineSession({
      onTelemetry: (value) => telemetry.push(value),
      onError: (message) => errors.push(message),
    });

    session.postPlan('{"plan":true}');
    await session.prepare();
    await settle();

    const node = FakeNode.latest;
    expect(session.isReady).toBe(true);
    expect(node?.port.posted[0]?.type).toBe("wasm");
    expect(node?.port.posted.some((message) => message.type === "plan" && message.json === '{"plan":true}')).toBe(true);

    session.postDiff('{"diff":true}');
    await settle();
    expect(node?.port.posted.at(-1)).toMatchObject({ type: "diff", json: '{"diff":true}' });

    session.play();
    expect(FakeContext.latest?.resumed).toBe(true);

    node?.port.emit({ type: "telemetry", frame: 4_800, playing: true, meters: [0.25, 0.125] });
    expect(telemetry.at(-1)).toMatchObject({ frame: 4_800, playing: true, meters: [0.25, 0.125] });

    session.seek(9_600);
    expect(node?.port.posted.at(-1)).toMatchObject({ type: "seek", frame: 9_600 });

    expect(errors).toEqual([]);
  });

  it("reports a missing wasm artifact and stays silent instead of throwing", async () => {
    installBrowser();
    (globalThis as Record<string, unknown>)["fetch"] = (): Promise<Response> => Promise.resolve(new Response("nope", { status: 404 }));
    const errors: string[] = [];

    const session = new WebAudioEngineSession({
      onTelemetry: () => undefined,
      onError: (message) => errors.push(message),
    });

    session.postPlan("{}");
    await session.prepare();

    expect(session.isUnavailable).toBe(true);
    expect(session.isReady).toBe(false);
    expect(errors[0]).toContain("404");
  });

  it("falls back when the browser has no AudioWorklet", async () => {
    (globalThis as Record<string, unknown>)["AudioContext"] = undefined;
    const errors: string[] = [];

    const session = new WebAudioEngineSession({
      onTelemetry: () => undefined,
      onError: (message) => errors.push(message),
    });

    await session.prepare();

    expect(session.isUnavailable).toBe(true);
    expect(errors[0]).toContain("AudioWorklet");
  });

  it("posts each SoundFont bank once, ahead of the plan that plays it, and holds back a plan whose bank failed", async () => {
    installBrowser();
    const fetched: string[] = [];

    (globalThis as Record<string, unknown>)["fetch"] = (url: string): Promise<Response> => {
      fetched.push(url);

      return Promise.resolve(new Response(new ArrayBuffer(url.endsWith(".wasm") ? 16 : 8), { status: url.includes("missing") ? 404 : 200 }));
    };

    const errors: string[] = [];
    const session = new WebAudioEngineSession({ onTelemetry: () => undefined, onError: (message) => errors.push(message) });
    const plan = (path: string) => JSON.stringify({ tracks: [{ instrument: { kind: "soundfont", params: { path, bank: 0, program: 21 } } }] });

    session.postPlan(plan("gm/bank.sf2"));
    session.postDiff(JSON.stringify({ kind: "replacePlan", plan: JSON.parse(plan("gm/bank.sf2")) as unknown }));
    session.postPlan(plan("gm/missing.sf2"));
    await session.prepare();
    await settle();
    await settle();

    const types = FakeNode.latest?.port.posted.map((message) => `${message.type}${message.path === undefined ? "" : `:${message.path}`}`);

    expect(types).toEqual(["wasm", "soundfont:gm/bank.sf2", "plan", "diff"]);
    expect(fetched.filter((url) => url.endsWith(".sf2"))).toEqual(["/@nodaw-content/gm/bank.sf2", "/@nodaw-content/gm/missing.sf2"]);
    expect(errors).toEqual(["SoundFont `gm/missing.sf2` is not installed (404)"]);
  });
});
