import { afterEach, describe, expect, it } from "vitest";

import { WebPackFileLoader } from "@/Infrastructure/Native/Mock/Models/WebPackFileLoader";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const FILES: Readonly<Record<string, string>> = {
  "/@nodaw-content/kits/house.sfz": "<region> key=36 sample=samples/k.wav\n<region> key=42 sample=samples/h.wav\n",
  "/@nodaw-content/kits/samples/k.wav": "kick",
  "/@nodaw-content/kits/samples/h.wav": "hat",
  "/@nodaw-content/sfx/samples/hit.wav": "hit",
};

describe("WebPackFileLoader", () => {
  it("hands a kit's SFZ with its samples and a patch's recorded source over once", async () => {
    const requested: string[] = [];

    globalThis.fetch = (input: RequestInfo | URL): Promise<Response> => {
      const url = input instanceof Request ? input.url : input.toString();
      const body = FILES[url];

      requested.push(url);

      return Promise.resolve(body === undefined ? new Response("missing", { status: 404 }) : new Response(body));
    };

    const plan = JSON.stringify({
      tracks: [
        { instrument: { kind: "kit", params: { synth: {}, samples: { path: "kits/house.sfz", notes: [36, 42], gainDb: 0 } } } },
        { instrument: { kind: "patch", params: { nodes: [{ kind: "sample", path: "sfx/samples/hit.wav" }, { kind: "env" }] } } },
      ],
    });

    const loader = new WebPackFileLoader();
    const files = await loader.missing(plan);

    expect(files.map((file) => file.path)).toEqual(["kits/samples/k.wav", "kits/samples/h.wav", "kits/house.sfz", "sfx/samples/hit.wav"]);

    loader.delivered(files.map((file) => file.path));

    expect(await loader.missing(plan)).toEqual([]);
    expect(requested).toHaveLength(4);
  });

  it("marks nothing when a fetch fails, so the next plan fetches the files again (review 1)", async () => {
    let failing = true;

    globalThis.fetch = (input: RequestInfo | URL): Promise<Response> => {
      const url = input instanceof Request ? input.url : input.toString();
      const body = FILES[url];

      if (failing && url.endsWith("k.wav")) {
        return Promise.resolve(new Response("busy", { status: 503 }));
      }

      return Promise.resolve(body === undefined ? new Response("missing", { status: 404 }) : new Response(body));
    };

    const plan = JSON.stringify({ tracks: [{ instrument: { kind: "sfizz", params: { path: "kits/house.sfz" } } }] });
    const loader = new WebPackFileLoader();

    await expect(loader.missing(plan)).rejects.toThrow("503");

    failing = false;

    expect((await loader.missing(plan)).map((file) => file.path)).toEqual(["kits/samples/k.wav", "kits/samples/h.wav", "kits/house.sfz"]);
  });
});
