import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { GeneratedSoundLine } from "@/Application/Audio/Models/GeneratedSoundLine";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { GeneratedSounds, SoundGenerationPort, SoundGenerationRequest } from "@/Application/Ports/Interfaces/SoundGenerationPort";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

const GENERATOR = contentPackFixture({
  id: "stable-audio-sfx",
  name: "Stable Audio 3 Small SFX",
  instruments: [],
  models: [{ id: "stable-audio-sfx/small-sfx", name: "Stable Audio 3 Small SFX", kind: "sfx-generator", version: "1.0", description: "Text to SFX.", attribution: "Powered by Stability AI" }],
});

class FakeGenerator implements SoundGenerationPort
{
  readonly requests: SoundGenerationRequest[] = [];

  generateSounds(request: SoundGenerationRequest): Promise<GeneratedSounds>
  {
    this.requests.push(request);

    const clips = request.seeds.map((seed) => ({ seed, wavBase64: Base64Bytes.encode(new Uint8Array([82, 73, 70, 70, seed % 256, 1, 2, 3])), frames: 4, sampleRate: 44_100, onsetSeconds: 0.12 }));

    return Promise.resolve({
      clips,
      model: { packId: "stable-audio-sfx", packVersion: "1.0", modelId: "stable-audio-sfx/small-sfx", modelVersion: "1.0", attribution: "Powered by Stability AI" },
      runtimeVersion: "test",
    });
  }

  cancelSoundGeneration(): Promise<boolean>
  {
    return Promise.resolve(false);
  }

  listenForSoundGenerationProgress(): Promise<() => void>
  {
    return Promise.resolve(() => undefined);
  }
}

function project(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Generated");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  return service;
}

function makeSfx(service: ProjectFileService, generator: FakeGenerator, switchedOn: boolean)
{
  const catalog = new ContentCatalog([GENERATOR], { index: [], notOffered: [], disabled: [], soundGeneration: switchedOn });
  const found = AgentToolSetFactory.create({ projectFiles: service, content: () => catalog, soundGeneration: generator }).find((entry) => entry.name === "make_sfx");

  if (found === undefined) {
    throw new Error("missing make_sfx");
  }

  return found;
}

describe("make_sfx generate", () => {
  it("stores every generated clip as its own sound with the prompt, seed and model to regenerate it", async () => {
    const service = project();
    const generator = new FakeGenerator();
    const tool = makeSfx(service, generator, true);

    expect(JSON.stringify(tool.inputSchema)).toContain("generate");

    const outcome = await tool.handle({ sets: [{ prefix: "door", generate: "heavy wooden door slams", count: 2, seconds: 3, seed: 11 }] }, { contextKey: "test", isCurrent: () => true });

    expect(outcome.ok).toBe(true);
    expect(generator.requests).toEqual([{ prompt: "heavy wooden door slams", seconds: 3, seeds: [11, 12] }]);

    const sounds = service.assets.soundTexts();
    const second = sounds.get("door-2") ?? "";
    const asset = /asset=(gen-door-2-[0-9a-f]{8}\.wav)/u.exec(second)?.[1] ?? "";

    expect(GeneratedSoundLine.read(second)).toEqual({ model: "stable-audio-sfx/small-sfx", version: "1.0", seed: 12, seconds: 3, onset: 0.12, prompt: "heavy wooden door slams" });
    expect(second).toContain("start=0.12");
    expect(service.assets.registeredSamples().has(asset)).toBe(true);
    expect(service.assets.toRequest()?.samples.map((sample) => sample.name)).toContain(asset);
    expect(outcome.ok && outcome.summary).toContain("Powered by Stability AI");
  });

  it("is not offered while the switch is off and falls back to the SFX catalog", async () => {
    const service = project();
    const generator = new FakeGenerator();
    const tool = makeSfx(service, generator, false);

    expect(JSON.stringify(tool.inputSchema)).not.toContain("generate");

    const outcome = await tool.handle({ sets: [{ prefix: "swish", generate: "coin pickup", count: 2 }] }, { contextKey: "test", isCurrent: () => true });

    expect(generator.requests).toEqual([]);
    expect(outcome.ok && outcome.summary).toContain("AI sound generation is off or not installed");
    expect(service.assets.soundTexts().has("swish")).toBe(true);
  });

  it("writes nothing when the project changes while the clips are generated", async () => {
    const service = project();
    const generator = new FakeGenerator();
    const original = generator.generateSounds.bind(generator);

    generator.generateSounds = (request) => {
      service.createProject("Other");

      return original(request);
    };

    const outcome = await makeSfx(service, generator, true).handle({ sets: [{ prefix: "late", generate: "door slam", count: 1 }] }, { contextKey: "test", isCurrent: () => true });

    expect(outcome.ok).toBe(false);
    expect(service.assets.soundTexts().has("late-1")).toBe(false);
    expect(service.assets.registeredSamples().size).toBe(0);
  });

  it("does not publish a recipe when the turn is canceled during its native registration", async () => {
    const service = project();
    const generator = new FakeGenerator();
    const controller = new AbortController();

    service.assets.setSampleRegistrar({
      register: () => {
        controller.abort();

        return Promise.resolve([]);
      },
      release: () => Promise.resolve(),
    });

    const outcome = await makeSfx(service, generator, true).handle({ sets: [{ prefix: "late", generate: "door slam", count: 1 }] }, {
      contextKey: "test",
      isCurrent: () => true,
      signal: controller.signal,
    });

    expect(outcome.ok).toBe(false);
    expect(service.assets.soundTexts().size).toBe(0);
  });
});
