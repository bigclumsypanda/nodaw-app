import { describe, expect, it } from "vitest";

import { GeneratedSoundLine } from "@/Application/Audio/Models/GeneratedSoundLine";
import { GeneratedSoundRegenerator } from "@/Application/Audio/Models/GeneratedSoundRegenerator";
import type { GeneratedSounds, SoundGenerationPort, SoundGenerationRequest } from "@/Application/Ports/Interfaces/SoundGenerationPort";
import { ProjectAssetStore } from "@/Application/Projects/ProjectFiles/Models/ProjectAssetStore";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

const recipe = (seed: number, asset: string): string =>
  `generated model=stable-audio-sfx/small-sfx@1.0 seed=${seed} seconds=2 onset=0.1 prompt=heavy door slam\nsample s asset=${asset} level=0.3 tune=-200 start=0.2 keytrack=off\nsample extra asset=gen-door-2-00000000.wav level=0.2\nmix m with=extra level=0.5\nfilter f lp cutoff=4000 res=0.7`;

describe("GeneratedSoundRegenerator", () => {
  it("takes the next seed the prompt's other clips leave free and replaces only the base source", async () => {
    const assets = new ProjectAssetStore();
    const requests: SoundGenerationRequest[] = [];

    const generation: SoundGenerationPort = {
      generateSounds: (request): Promise<GeneratedSounds> => {
        requests.push(request);

        return Promise.resolve({
          clips: [{ seed: request.seeds[0] ?? 0, wavBase64: Base64Bytes.encode(new Uint8Array([82, 73, 70, 70, 9])), frames: 1, sampleRate: 44_100, onsetSeconds: 0.05 }],
          model: { packId: "stable-audio-sfx", packVersion: "1.0", modelId: "stable-audio-sfx/small-sfx", modelVersion: "1.1", attribution: "Powered by Stability AI" },
          runtimeVersion: "test",
        });
      },
      cancelSoundGeneration: () => Promise.resolve(false),
      listenForSoundGenerationProgress: () => Promise.resolve(() => undefined),
    };

    assets.setSound("door-1", recipe(7, "gen-door-1-00000000.wav"));
    assets.setSound("door-2", recipe(8, "gen-door-2-00000000.wav"));

    const updated = await GeneratedSoundRegenerator.regenerate({ generation, assets, name: "door-1", recipe: recipe(7, "gen-door-1-00000000.wav") });

    expect(requests).toEqual([{ prompt: "heavy door slam", seconds: 2, seeds: [9] }]);
    expect(GeneratedSoundLine.read(updated)).toMatchObject({ seed: 9, version: "1.1", onset: 0.05 });
    expect(updated).toMatch(/sample s asset=gen-door-1-[0-9a-f]{8}\.wav level=0\.3 tune=-200 start=0\.15/u);
    expect(updated).toContain("sample extra asset=gen-door-2-00000000.wav level=0.2");
    expect(updated).toContain("filter f lp cutoff=4000");
    expect(assets.soundTexts().get("door-1")).toBe(updated);
  });

  it("refuses a recipe without its base source and a sound that changed while generating", async () => {
    const assets = new ProjectAssetStore();
    const edited = recipe(7, "gen-door-1-00000000.wav");

    const generation: SoundGenerationPort = {
      generateSounds: (request): Promise<GeneratedSounds> => {
        assets.setSound("door-1", `${edited}\ngain g level=0.5`);

        return Promise.resolve({
          clips: [{ seed: request.seeds[0] ?? 0, wavBase64: Base64Bytes.encode(new Uint8Array([82, 73, 70, 70, 1])), frames: 1, sampleRate: 44_100, onsetSeconds: 0 }],
          model: { packId: "stable-audio-sfx", packVersion: "1.0", modelId: "stable-audio-sfx/small-sfx", modelVersion: "1.0", attribution: null },
          runtimeVersion: "test",
        });
      },
      cancelSoundGeneration: () => Promise.resolve(false),
      listenForSoundGenerationProgress: () => Promise.resolve(() => undefined),
    };

    const layered = edited.replace("sample s asset=", "sample base asset=");

    assets.setSound("door-1", edited);

    await expect(GeneratedSoundRegenerator.regenerate({ generation, assets, name: "door-1", recipe: layered })).rejects.toThrow("no `sample s asset=gen-…` base source");
    await expect(GeneratedSoundRegenerator.regenerate({ generation, assets, name: "door-1", recipe: edited })).rejects.toThrow("changed while it was regenerating");
    expect(assets.soundTexts().get("door-1")).toBe(`${edited}\ngain g level=0.5`);
  });

  it("preserves edits made while the native sample registration is pending", async () => {
    const assets = new ProjectAssetStore();
    const original = recipe(7, "gen-door-1-00000000.wav");
    const edited = original.replace("level=0.3 tune=-200", "level=0.8 tune=100");

    const generation: SoundGenerationPort = {
      generateSounds: () =>
        Promise.resolve({
          clips: [{ seed: 8, wavBase64: Base64Bytes.encode(new Uint8Array([82, 73, 70, 70, 9])), frames: 1, sampleRate: 44_100, onsetSeconds: 0.05 }],
          model: { packId: "stable-audio-sfx", packVersion: "1.0", modelId: "stable-audio-sfx/small-sfx", modelVersion: "1.0", attribution: null },
          runtimeVersion: "test",
        }),
      cancelSoundGeneration: () => Promise.resolve(false),
      listenForSoundGenerationProgress: () => Promise.resolve(() => undefined),
    };

    assets.setSound("door-1", original);

    assets.setSampleRegistrar({
      register: () => {
        assets.setSound("door-1", edited);

        return Promise.resolve([]);
      },
      release: () => Promise.resolve(),
    });

    await expect(GeneratedSoundRegenerator.regenerate({ generation, assets, name: "door-1", recipe: original })).rejects.toThrow("changed while it was regenerating");
    expect(assets.soundTexts().get("door-1")).toBe(edited);
  });
});
