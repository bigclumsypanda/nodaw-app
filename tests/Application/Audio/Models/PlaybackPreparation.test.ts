import { describe, expect, it } from "vitest";

import { PlaybackPreparation } from "@/Application/Audio/Models/PlaybackPreparation";

describe("PlaybackPreparation", () => {
  it("counts a load while it runs and as finished once it settles, failed or not", async () => {
    const preparation = new PlaybackPreparation();
    const seen: number[] = [];
    let finish: () => void = () => undefined;

    preparation.subscribe(() => seen.push(preparation.state().active));

    const running = preparation.track(() => new Promise<void>((resolve) => (finish = resolve)));

    expect(preparation.state()).toMatchObject({ active: 1, finished: 0 });
    finish();
    await running;
    await expect(preparation.track(() => Promise.reject(new Error("refused")))).rejects.toThrow("refused");

    expect(preparation.state()).toMatchObject({ active: 0, finished: 2 });
    expect(seen).toEqual([1, 0, 1, 0]);
  });

  it("follows the plugins of the plan about to load and ignores another load's", () => {
    const preparation = new PlaybackPreparation();

    preparation.expect([{ node: "track:keys", plugin: "sfizz" }]);
    expect(preparation.state().plugins).toMatchObject([{ node: "track:keys", name: null, stage: "waiting" }]);

    preparation.started("track:keys", "sfizz", "restoring");
    preparation.started("track:gone", "Surge XT", "ready");
    expect(preparation.state().plugins).toMatchObject([{ node: "track:keys", name: "sfizz", stage: "restoring" }]);

    preparation.started("track:keys", null, "ready");
    expect(preparation.state().plugins).toMatchObject([{ name: "sfizz", stage: "ready" }]);
  });
});
