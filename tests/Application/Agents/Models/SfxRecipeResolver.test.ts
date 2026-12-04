import { describe, expect, it } from "vitest";

import { SfxRecipeResolver } from "@/Application/Agents/Models/SfxRecipeResolver";

describe("SfxRecipeResolver", () => {
  it("turns a recorded library one-shot into a varied sample recipe, and one variant of it", () => {
    const base = SfxRecipeResolver.resolve("sfx/lib/impact/metal-heavy-1", new Map());
    const variant = SfxRecipeResolver.resolve("sfx/lib/impact/metal-heavy-1@7:2", new Map());

    expect(base).toMatchObject({ ok: true, name: "lib-impact-metal-heavy-1", source: "library", variant: null });
    expect(base.ok ? base.text : "").toMatch(/^sample s sound=sfx\/lib\/impact\/metal-heavy-1 .*vary s\.tuneCents/u);
    expect(variant).toMatchObject({ ok: true, source: "library", variant: { seed: 7, index: 2 } });
    expect(variant.ok ? variant.text : "").not.toContain("vary");
  });

  it("finds a description among the library one-shots by their words, a built-in still winning a tie", () => {
    const library = [
      { id: "sfx/lib/scifi/thruster-fire", tags: ["scifi", "engine"], description: "Thruster firing, a roaring jet of fire" },
      { id: "sfx/lib/foley/wind-gust", tags: ["foley", "wind"], description: "A gust of wind through trees" },
    ];

    expect(SfxRecipeResolver.resolveDescription("roaring fire jet", new Map(), library)).toMatchObject({ ok: true, name: "lib-scifi-thruster-fire", source: "library" });
    expect(SfxRecipeResolver.resolveDescription("laser zap", new Map(), library)).toMatchObject({ ok: true, name: "laser", source: "builtin" });
    const none = SfxRecipeResolver.resolveDescription("fairy sparkle", new Map(), library);

    expect(none.ok ? "" : none.error).toContain("2 library one-shots");
  });
});
