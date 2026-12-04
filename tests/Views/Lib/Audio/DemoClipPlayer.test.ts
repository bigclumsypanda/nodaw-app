import { afterEach, describe, expect, it, vi } from "vitest";

import { DemoClipPlayer } from "@/Views/Lib/Audio/DemoClipPlayer";

describe("DemoClipPlayer lifecycle", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("does not recreate a disposed context for an obsolete download", async () => {
    const constructor = vi.fn();

    vi.stubGlobal("AudioContext", constructor);

    const player = new DemoClipPlayer();

    player.dispose();
    await player.play({ base64: "", isCurrent: () => false, onEnded: vi.fn() });

    expect(constructor).not.toHaveBeenCalled();
  });

  it("does not allocate a source when Stop arrives during context resume", async () => {
    let finishResume: () => void = () => undefined;
    let current = true;

    const context = {
      decodeAudioData: vi.fn().mockResolvedValue({}),
      resume: vi.fn(() => new Promise<void>((resolve) => (finishResume = resolve))),
      createBufferSource: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
    };

    vi.stubGlobal(
      "AudioContext",
      vi.fn(function() {
        return context;
      }),
    );

    const player = new DemoClipPlayer();
    const playing = player.play({ base64: "", isCurrent: () => current, onEnded: vi.fn() });

    await vi.waitFor(() => expect(context.resume).toHaveBeenCalled());
    current = false;
    player.dispose();
    finishResume();
    await playing;

    expect(context.createBufferSource).not.toHaveBeenCalled();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it("disconnects a stopped source and releases its completion callback", async () => {
    const source = { buffer: null, onended: null, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() };

    const context = {
      destination: {},
      decodeAudioData: vi.fn().mockResolvedValue({}),
      resume: vi.fn().mockResolvedValue(undefined),
      createBufferSource: vi.fn(() => source),
      close: vi.fn().mockResolvedValue(undefined),
    };

    vi.stubGlobal(
      "AudioContext",
      vi.fn(function() {
        return context;
      }),
    );

    const player = new DemoClipPlayer();

    await player.play({ base64: "", isCurrent: () => true, onEnded: vi.fn() });
    expect(source.start).toHaveBeenCalledOnce();
    player.stop();
    player.dispose();

    expect(source.stop).toHaveBeenCalledOnce();
    expect(source.disconnect).toHaveBeenCalledOnce();
    expect(source.onended).toBeNull();
    expect(context.close).toHaveBeenCalledOnce();
  });
});
