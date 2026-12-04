import { afterEach, describe, expect, it } from "vitest";

import { DevContentIndex } from "@/Infrastructure/Native/Mock/Models/DevContentIndex";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("DevContentIndex", () => {
  it("lists only what the wasm engine plays: SoundFont instruments and portable SFZ", async () => {
    const gm = contentPackFixture({
      id: "gm-dev",
      instruments: [{ id: "gm-dev/accordion", name: "Accordion", path: "gm.sf2", bank: 0, program: 21, tier: "gm", roles: ["keys"], tags: ["gm"], description: "GM accordion.", gainDb: 20 }],
    });

    const kits = contentPackFixture({
      id: "sonic-pi-kits",
      instruments: [{ id: "sonic-pi-kits/house", name: "House", path: "house.sfz", roles: ["drums"], tags: ["kit"], description: "House kit.", gainDb: 23, portable: true }],
    });

    globalThis.fetch = (): Promise<Response> => Promise.resolve(new Response(JSON.stringify([contentPackFixture(), gm, kits, { broken: true }])));

    const packs = await DevContentIndex.load("/@nodaw-content/index.json");

    expect(packs.map((pack) => pack.id)).toEqual(["gm-dev", "sonic-pi-kits"]);
  });

  it("is an empty library when the dev server has no index", async () => {
    globalThis.fetch = (): Promise<Response> => Promise.resolve(new Response("missing", { status: 404 }));

    expect(await DevContentIndex.load("/@nodaw-content/index.json")).toEqual([]);
  });
});
