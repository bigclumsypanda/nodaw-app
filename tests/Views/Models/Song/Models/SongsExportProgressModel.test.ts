import { describe, expect, it } from "vitest";

import { SongsExportProgressModel } from "@/Views/Models/Song/Models/SongsExportProgressModel";

describe("SongsExportProgressModel", () => {
  it("moves within a song's render share as the render reports", () => {
    const step = { phase: "render", index: 1, total: 2, song: "Dusk" } as const;

    expect(SongsExportProgressModel.percent(step)).toBe(38);
    expect(SongsExportProgressModel.percent({ ...step, fraction: 0.5 })).toBe(49);
    expect(SongsExportProgressModel.percent({ ...step, fraction: 1 })).toBe(60);
  });
});
