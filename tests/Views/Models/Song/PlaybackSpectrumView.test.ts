import { describe, expect, it, vi } from "vitest";

import { MIX_EQ_SPECTRUM } from "@/Views/Models/Song/Config/MixEffectsConfig";
import { PlaybackSpectrumView } from "@/Views/Models/Song/Models/PlaybackSpectrumView";

describe("PlaybackSpectrumView", () => {
  it("rises at once, falls slowly, sinks away when the song stops and passes taps on", () => {
    const view = new PlaybackSpectrumView();
    const tapper = vi.fn();

    view.connect(tapper);
    view.tap({ track: "bass", slot: 0 });
    expect(tapper).toHaveBeenCalledWith({ track: "bass", slot: 0 });

    view.update({ pre: [-20, -40], post: [-10, -40] });
    view.update({ pre: [-60, -30], post: [-60, -40] });
    expect(view.snapshot()).toEqual({ pre: [-20 - MIX_EQ_SPECTRUM.fallDb, -30], post: [-10 - MIX_EQ_SPECTRUM.fallDb, -40] });

    for (let tick = 0; tick < 100; tick += 1) {
      view.update(null);
    }

    expect(view.snapshot()).toBeNull();
    view.update({ pre: [-20], post: [-20] });
    view.tap(null);
    expect(tapper).toHaveBeenLastCalledWith(null);
    expect(view.snapshot()).toBeNull();
  });
});
