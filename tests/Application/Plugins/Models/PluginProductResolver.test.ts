import { describe, expect, it } from "vitest";

import { PluginProductResolver } from "@/Application/Plugins/Models/PluginProductResolver";

describe("PluginProductResolver", () => {
  it("knows a product by its stable id, by vendor and name with an edition word, and never by brand words alone", () => {
    expect(PluginProductResolver.product({ id: "org.surge-synth-team.surge-xt", name: "Anything", vendor: "", kind: "instrument" })?.name).toBe("Surge XT");
    expect(PluginProductResolver.product({ id: "x", name: "Pianoteq 8 STAGE", vendor: "Modartt", kind: "instrument" })?.name).toBe("Pianoteq");
    expect(PluginProductResolver.product({ id: "x", name: "Serum", vendor: "Xfer Records", kind: "instrument" })?.name).toBe("Serum");
    expect(PluginProductResolver.product({ id: "x", name: "Pianoteq Clone", vendor: "Modartt", kind: "instrument" })).toBeUndefined();
    expect(PluginProductResolver.product({ id: "x", name: "Serum", vendor: "Someone Else", kind: "instrument" })).toBeUndefined();
    expect(PluginProductResolver.product({ id: "x", name: "Serum", vendor: "Xfer Records", kind: "effect" })).toBeUndefined();
    expect(PluginProductResolver.product({ id: "x", name: "Mini V3", vendor: "Arturia", kind: "instrument" })?.name).toBe("Arturia V Collection synths");
    expect(PluginProductResolver.product({ id: "x", name: "BBC Symphony Orchestra Discover", vendor: "Spitfire Audio", kind: "instrument" })?.name).toBe("Spitfire BBC Symphony Orchestra");
    expect(PluginProductResolver.product({ id: "x", name: "Spitfire Audio", vendor: "Spitfire Audio", kind: "instrument" })?.container).toBe(true);
    expect(PluginProductResolver.product({ id: "x", name: "Massive", vendor: "Native Instruments", kind: "instrument" })?.name).toBe("Massive");
  });

  it("leaves an unknown plugin unmarked, reads its kinds from its name, and puts the user's mark and turned-off kinds on top", () => {
    const unknown = PluginProductResolver.profile({ id: "x", name: "Toy", vendor: "Toys", kind: "instrument" }, undefined);
    const named = PluginProductResolver.profile({ id: "x", name: "GrandPiano Electric", vendor: "Toys", kind: "instrument" }, undefined);
    const marked = PluginProductResolver.profile({ id: "x", name: "Pianoteq 8", vendor: "Modartt", kind: "instrument" }, { quality: "basic", disabledKinds: ["mallets"] });

    expect(unknown).toMatchObject({ rating: null, kinds: [], kindsFrom: null, product: null, presetsAreFinished: true });
    expect(unknown.allowed).toHaveLength(17);
    expect(named).toMatchObject({ kinds: ["piano"], kindsFrom: "name" });
    expect(marked).toMatchObject({ rating: "basic", kinds: ["piano"], kindsFrom: "product", product: "Pianoteq" });
    expect(marked.allowed).not.toContain("mallets");
  });
});
