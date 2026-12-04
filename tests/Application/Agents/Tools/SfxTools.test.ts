import { describe, expect, it } from "vitest";

import type { NoDawBoundTool } from "@/Application/Agents/Interfaces/NoDawBoundTool";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { DEFAULT_ZZFX } from "@/Application/Audio/Config/ZzfxDefaults";
import { PatchTextParser } from "@/Application/Audio/Models/PatchTextParser";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { AnalysisPort, ExportSfxVariantsRequest, ExportSfxVariantsResult, SfxMetricsEntry, SfxMetricsRequest } from "@/Application/Ports/Interfaces/AnalysisPort";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";
import { FakeAssistantFileServices } from "@test/Fakes/FakeAssistantFileServices";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

const RECIPE = "osc sine level=0.8 oct=2 | filter lp cutoff=2400 res=1.1 | gain level=0.85 | env amp a=0.001 d=0.05 s=0 r=0.04 -> amp";

function fixture(): { readonly service: ProjectFileService; readonly disk: InMemoryProjectFilePort }
{
  const disk = new InMemoryProjectFilePort();
  const service = new ProjectFileService(disk, new InMemoryProjectRecoveryPort());

  service.createProject("Sfx");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  return { service, disk };
}

function tool(service: ProjectFileService, name: string, analysis?: AnalysisPort, assistantFiles = new FakeAssistantFileServices()): NoDawBoundTool
{
  const found = AgentToolSetFactory.create({ projectFiles: service, assistantFiles, ...(analysis === undefined ? {} : { analysis }) }).find((entry) => entry.name === name);

  if (found === undefined) {
    throw new Error(`missing tool ${name}`);
  }

  return found;
}

async function call(service: ProjectFileService, name: string, input: Record<string, unknown>, analysis?: AnalysisPort, assistantFiles?: FakeAssistantFileServices)
{
  return tool(service, name, analysis, assistantFiles).handle(input, { contextKey: "test", isCurrent: () => true });
}

async function revision(service: ProjectFileService): Promise<string>
{
  const outcome = await call(service, "get_song", {});

  if (!outcome.ok) {
    throw new Error(outcome.error);
  }

  return (outcome.data as { revision: string }).revision;
}

function exportPort(result: ExportSfxVariantsResult | null, seen?: ExportSfxVariantsRequest[]): AnalysisPort
{
  return {
    listenAnalysis: () => Promise.reject(new Error("unused")),
    analyzeStems: () => Promise.reject(new Error("no stem analysis")),
    cancelStems: () => Promise.resolve(),
    cachedStems: () => Promise.resolve([]),
    pickReference: () => Promise.resolve(null),
    measureReference: () => Promise.reject(new Error("no reference")),
    renderInternalImage: () => Promise.reject(new Error("unused")),
    exportSong: () => Promise.resolve(null),
    renderSong: () => Promise.reject(new Error("rendering is not available here")),
    pickExportFolder: () => Promise.resolve(null),
    exportSongs: () => Promise.reject(new Error("songs export is not available here")),
    cancelExportSongs: () => Promise.resolve(),
    listenForSongsExportProgress: () => Promise.resolve(() => undefined),
    listenForExportProgress: () => Promise.resolve(() => undefined),
    exportLoop: () => Promise.resolve(null),
    exportStems: () => Promise.resolve(null),
    exportMidi: () => Promise.resolve(null),
    renderExport: () =>
      Promise.resolve({ format: "ogg", mimeType: "audio/ogg", dataBase64: "", bytes: 0, frames: 0, integratedLufs: null, truePeakDb: null, steadyState: true, policy: "steady-state" }),
    exportGame: () => Promise.resolve(null),
    collectProject: () => Promise.resolve(null),
    exportDawproject: () => Promise.resolve(null),
    exportReaper: () => Promise.resolve(null),
    exportSfxVariants: (request: ExportSfxVariantsRequest) => {
      seen?.push(request);

      return Promise.resolve(result);
    },
    sfxMetrics: () => Promise.resolve([]),
  };
}

function metricsPort(seen?: SfxMetricsRequest[]): AnalysisPort
{
  return {
    listenAnalysis: () => Promise.reject(new Error("unused")),
    analyzeStems: () => Promise.reject(new Error("no stem analysis")),
    cancelStems: () => Promise.resolve(),
    cachedStems: () => Promise.resolve([]),
    pickReference: () => Promise.resolve(null),
    measureReference: () => Promise.reject(new Error("no reference")),
    renderInternalImage: () => Promise.reject(new Error("unused")),
    exportSong: () => Promise.resolve(null),
    renderSong: () => Promise.reject(new Error("rendering is not available here")),
    pickExportFolder: () => Promise.resolve(null),
    exportSongs: () => Promise.reject(new Error("songs export is not available here")),
    cancelExportSongs: () => Promise.resolve(),
    listenForSongsExportProgress: () => Promise.resolve(() => undefined),
    listenForExportProgress: () => Promise.resolve(() => undefined),
    exportLoop: () => Promise.resolve(null),
    exportStems: () => Promise.resolve(null),
    exportMidi: () => Promise.resolve(null),
    renderExport: () =>
      Promise.resolve({ format: "ogg", mimeType: "audio/ogg", dataBase64: "", bytes: 0, frames: 0, integratedLufs: null, truePeakDb: null, steadyState: true, policy: "steady-state" }),
    exportGame: () => Promise.resolve(null),
    collectProject: () => Promise.resolve(null),
    exportDawproject: () => Promise.resolve(null),
    exportReaper: () => Promise.resolve(null),
    exportSfxVariants: () => Promise.resolve(null),
    sfxMetrics: (request: SfxMetricsRequest) => {
      seen?.push(request);

      return Promise.resolve(request.plans.map((_plan, index): SfxMetricsEntry => ({
        durationMs: 120 + index,
        rmsDbfs: -18 - index * 0.2,
        peakDbfs: -6,
        attackMs: 3,
        centroidHz: 1_200,
      })));
    },
  };
}

describe("write_sfx", () => {
  it("stores a project sound, assigns it and reports it with its users", async () => {
    const { service, disk } = fixture();
    const written = await call(service, "write_sfx", { name: "blip2", recipe: RECIPE });

    expect(written.ok, written.ok ? "" : written.error).toBe(true);
    expect(service.assets.soundTexts().get("blip2")).toBe(RECIPE);

    const assigned = await call(service, "set_sound", {
      revision: await revision(service),
      sounds: [{ track: "lead", preset: "sfx/blip2" }],
    });

    expect(assigned.ok, assigned.ok ? "" : assigned.error).toBe(true);
    expect(service.activeSong().score).toContain("track lead sound=sfx/blip2");

    const outline = await call(service, "get_song", {});
    const sounds = outline.ok ? (outline.data as { sounds: Array<{ name: string; recipe: string; usedBy: string[] }> }).sounds : [];

    expect(sounds).toContainEqual({ name: "blip2", recipe: RECIPE, usedBy: ["lead"] });

    await service.saveProjectAs();
    expect(disk.assetsFor("/mem/project.nodaw")?.sounds).toContainEqual({ name: "blip2", text: RECIPE });
  });

  it("converts a canonical ZzFX array into a stored patch recipe", async () => {
    const { service } = fixture();
    const outcome = await call(service, "write_sfx", { name: "arr", recipe: { zzfx: [...DEFAULT_ZZFX] } });

    expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);
    const text = service.assets.soundTexts().get("arr") ?? "";

    expect(text).toContain("zzfx zzfx1");
    expect(PatchTextParser.parse(text).ok).toBe(true);
  });

  it("refuses to overwrite a different recipe or shadow a built-in without replace", async () => {
    const { service } = fixture();

    expect((await call(service, "write_sfx", { name: "blip2", recipe: RECIPE })).ok).toBe(true);
    expect((await call(service, "write_sfx", { name: "blip2", recipe: RECIPE })).ok).toBe(true);

    const different = `${RECIPE} | gain g2 level=0.5`;
    const refused = await call(service, "write_sfx", { name: "blip2", recipe: different });

    expect(refused.ok).toBe(false);
    expect(refused.ok ? "" : refused.error).toContain("replace: true");

    const replaced = await call(service, "write_sfx", { name: "blip2", recipe: different, replace: true });

    expect(replaced.ok).toBe(true);
    expect(service.assets.soundTexts().get("blip2")).toBe(different);

    const shadow = await call(service, "write_sfx", { name: "coin", recipe: RECIPE });

    expect(shadow.ok).toBe(false);
    expect(shadow.ok ? "" : shadow.error).toContain("built-in");

    const overridden = await call(service, "write_sfx", { name: "coin", recipe: RECIPE, replace: true });

    expect(overridden.ok).toBe(true);
    expect(service.assets.soundTexts().get("coin")).toBe(RECIPE);
  });

  it("reports validation errors instead of throwing", async () => {
    const { service } = fixture();

    for (
      const [input, expected] of [
        [{ name: "Bad Name", recipe: RECIPE }, "invalid characters"],
        [{ name: "blip2" }, "recipe is required"],
        [{ name: "blip2", recipe: "osc saw level=2" }, "recipe is invalid"],
        [{ name: "blip2", recipe: { zzfx: DEFAULT_ZZFX.slice(0, 19) } }, "exactly 20 finite numbers"],
        [{ name: "blip2", recipe: { zzfx: [...DEFAULT_ZZFX], extra: 1 } }, "only hold zzfx"],
        [{ name: "blip2", recipe: RECIPE, replace: "yes" }, "must be a boolean"],
      ] as const
    ) {
      const outcome = await call(service, "write_sfx", input);

      expect(outcome.ok, JSON.stringify(input)).toBe(false);
      expect(outcome.ok ? "" : outcome.error).toContain(expected);
    }
  });
});

describe("render_sfx", () => {
  it("generates seeded variant plans and returns the exported files", async () => {
    const { service } = fixture();
    const seen: ExportSfxVariantsRequest[] = [];

    const port = exportPort({ directory: "/mem/sfx", files: [{ path: "/mem/sfx/coin_01.wav", rmsDbfs: -18, peakDbfs: -3.2 }] }, seen);

    const outcome = await call(service, "render_sfx", { name: "sfx/coin", seed: 7, count: 3 }, port);

    expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.baseName).toBe("coin");
    expect(seen[0]?.folder).toBe("/home/user/Music/NoDAW/SFX");
    expect(seen[0]?.overwrite).toBe(false);
    expect(seen[0]?.targetRmsDbfs).toBeUndefined();
    expect(seen[0]?.plans).toHaveLength(3);

    const plans = seen[0]?.plans as RenderPlan[];

    for (const plan of plans) {
      expect(plan.tracks[0]?.instrument.kind).toBe("patch");
    }

    expect(plans[0]).not.toEqual(plans[1]);

    const data = outcome.ok ? (outcome.data as { directory: string; files: Array<{ path: string; rmsDbfs: number | null }> }) : null;

    expect(data?.directory).toBe("/mem/sfx");
    expect(data?.files[0]?.path).toBe("/mem/sfx/coin_01.wav");
    expect(data?.files[0]?.rmsDbfs).toBe(-18);
  });

  it("accepts a bare name, an inline recipe and export options", async () => {
    const { service } = fixture();
    const seen: ExportSfxVariantsRequest[] = [];
    const port = exportPort({ directory: "/mem/sfx", files: [] }, seen);

    expect((await call(service, "render_sfx", { name: "coin", seed: 2, count: 1 }, port)).ok).toBe(true);
    expect((await call(service, "render_sfx", { recipe: RECIPE, seed: 2, count: 2, targetRmsDbfs: -20, suggestedName: "my-blast" }, port)).ok).toBe(true);
    expect(seen[0]?.plans).toHaveLength(1);
    expect(seen[1]?.plans).toHaveLength(2);
    expect(seen[1]?.baseName).toBe("my-blast");
    expect(seen[1]?.targetRmsDbfs).toBe(-20);
    expect((await call(service, "render_sfx", { name: "coin", count: 1, folder: "D:\\Game\\Audio", overwrite: true }, port)).ok).toBe(true);
    expect(seen[2]).toMatchObject({ folder: "D:\\Game\\Audio", overwrite: true });
  });

  it("is an assistant file action: off with the switch, recorded when it runs", async () => {
    const { service } = fixture();
    const files = new FakeAssistantFileServices();
    const port = exportPort({ directory: "/home/user/Music/NoDAW/SFX", files: [{ path: "/home/user/Music/NoDAW/SFX/coin_01.wav", rmsDbfs: -18, peakDbfs: -3 }] });

    expect((await call(service, "render_sfx", { name: "coin", count: 1 }, port, files)).ok).toBe(true);
    expect(files.recorded).toEqual(["Rendered 1 variant into `/home/user/Music/NoDAW/SFX` (seed 7)."]);

    files.on = false;

    expect((await call(service, "render_sfx", { name: "coin", count: 1 }, port, files)).ok).toBe(false);
  });

  it("resolves project sounds and reports unknown references", async () => {
    const { service } = fixture();
    const seen: ExportSfxVariantsRequest[] = [];
    const port = exportPort({ directory: "/mem/sfx", files: [] }, seen);

    expect((await call(service, "write_sfx", { name: "blip2", recipe: RECIPE })).ok).toBe(true);
    expect((await call(service, "render_sfx", { name: "sfx/blip2", count: 1 }, port)).ok).toBe(true);

    const unknown = await call(service, "render_sfx", { name: "coinz", count: 1 }, port);

    expect(unknown.ok).toBe(false);
    expect(unknown.ok ? "" : unknown.error).toContain("Unknown sound");
    expect(unknown.ok ? "" : unknown.error).toContain("sfx/coin");
  });

  it("reports an empty export and degrades without the native runtime", async () => {
    const { service } = fixture();
    const empty = await call(service, "render_sfx", { name: "coin", count: 1 }, exportPort(null));

    expect(empty.ok ? "" : empty.error).toContain("nothing was exported");

    const offline = await call(service, "render_sfx", { name: "coin", count: 1 });

    expect(offline.ok).toBe(false);
    expect(offline.ok ? "" : offline.error).toContain("native audio runtime");
  });

  it("reports validation errors for count, seed and recipe options", async () => {
    const { service } = fixture();
    const port = exportPort({ directory: "/mem/sfx", files: [] });

    for (
      const [input, expected] of [
        [{ count: 1 }, "pass a sound `name` or an inline `recipe`"],
        [{ name: "coin", recipe: RECIPE }, "not both"],
        [{ name: "coin", count: 0 }, "count must be at least 1"],
        [{ name: "coin", count: 17 }, "count must be at most 16"],
        [{ name: "coin", seed: 1.5 }, "seed must be a whole number"],
        [{ name: "coin", targetRmsDbfs: 3 }, "targetRmsDbfs must be at most 0"],
        [{ recipe: "osc saw level=2", count: 1 }, "recipe is invalid"],
      ] as const
    ) {
      const outcome = await call(service, "render_sfx", input, port);

      expect(outcome.ok, JSON.stringify(input)).toBe(false);
      expect(outcome.ok ? "" : outcome.error).toContain(expected);
    }
  });
});

describe("make_sfx", () => {
  it("makes a whole request in one call and stores one sound per set", async () => {
    const { service } = fixture();
    const seen: SfxMetricsRequest[] = [];
    const port = metricsPort(seen);

    const outcome = await call(service, "make_sfx", {
      sets: [
        { name: "sfx/laser", prefix: "ui-click", count: 8 },
        { recipe: RECIPE, prefix: "sword-swing", count: 6, seed: 3 },
        { description: "coin pickup", prefix: "coin-pickup", count: 4 },
      ],
    }, port);

    expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.plans).toHaveLength(18);
    expect(outcome.ok ? outcome.summary : "").toContain("Made 18 variants across 3 sets");

    const sounds = service.assets.soundTexts();

    expect(sounds.size).toBe(3);
    expect(sounds.has("ui-click")).toBe(true);
    expect(sounds.has("sword-swing")).toBe(true);
    expect(sounds.has("coin-pickup")).toBe(true);
    expect(sounds.get("ui-click") ?? "").toContain("vary ");
    expect(sounds.get("coin-pickup")).toContain("zzfx");

    if (!outcome.ok) {
      throw new Error(outcome.error);
    }

    const data = outcome.data as { sets: Array<{ prefix: string; count: number; variants: Array<{ id: string; rmsDbfs: number | null }>; rmsSpreadDb: number | null }>; metricsMeasured: boolean };

    expect(data?.metricsMeasured).toBe(true);
    expect(data?.sets.map((set) => set.prefix)).toEqual(["ui-click", "sword-swing", "coin-pickup"]);
    expect(data?.sets[0]?.variants).toHaveLength(8);
    expect(data?.sets[0]?.variants[0]?.id).toBe("sfx/ui-click@7:1");
    expect(data?.sets[1]?.variants[5]?.id).toBe("sfx/sword-swing@3:6");
    expect(data?.sets[1]?.rmsSpreadDb).toBeCloseTo(0.2 * 5, 5);
  });

  it("resolves a free-text description through the SFX catalog", async () => {
    const { service } = fixture();
    const outcome = await call(service, "make_sfx", { sets: [{ description: "laser zap", prefix: "blaster", count: 2 }] }, metricsPort());

    expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);
    expect(service.assets.soundTexts().get("blaster") ?? "").toContain("zzfx zap");
  });

  it("says when a set's variants are identical because the recipe varies nothing", async () => {
    const { service } = fixture();
    const flat = { durationMs: 90, rmsDbfs: -26, peakDbfs: -15, attackMs: 1, centroidHz: 2_400 };
    const port = { ...metricsPort(), sfxMetrics: (request: SfxMetricsRequest) => Promise.resolve(request.plans.map((): SfxMetricsEntry => flat)) };
    const outcome = await call(service, "make_sfx", { sets: [{ recipe: RECIPE, prefix: "ui-tap", count: 3 }] }, port);

    expect(outcome.ok ? outcome.summary : "").toContain("Identical variants in ui-tap: the recipe varies nothing");
  });

  it("assigns a variant reference to a track", async () => {
    const { service } = fixture();

    expect((await call(service, "make_sfx", { sets: [{ name: "laser", prefix: "ui-click", count: 4 }] }, metricsPort())).ok).toBe(true);

    const assigned = await call(service, "set_sound", {
      revision: await revision(service),
      sounds: [{ track: "lead", preset: "sfx/ui-click@7:3" }],
    });

    expect(assigned.ok, assigned.ok ? "" : assigned.error).toBe(true);
    expect(service.activeSong().score).toContain("track lead sound=sfx/ui-click@7:3");
  });

  it("validates the whole batch before writing anything", async () => {
    const { service } = fixture();

    for (
      const [input, expected] of [
        [{}, "sets must be an array"],
        [{ sets: [] }, "sets must not be empty"],
        [{ sets: [{ prefix: "x" }] }, "pass one of name, recipe or description"],
        [{ sets: [{ name: "coin", recipe: RECIPE, prefix: "x" }] }, "exactly one of name, recipe or description"],
        [{ sets: [{ name: "coin", prefix: "Bad Name" }] }, "invalid characters"],
        [{ sets: [{ name: "coin", prefix: "a" }, { name: "coin", prefix: "a" }] }, "used by another set"],
        [{ sets: [{ name: "coin", prefix: "a", count: 30 }] }, "count must be at most 16"],
        [{ sets: Array.from({ length: 9 }, (_entry, index) => ({ name: "coin", prefix: `p${index}` })) }, "at most 8 entries"],
        [{ sets: Array.from({ length: 4 }, (_entry, index) => ({ name: "coin", prefix: `p${index}`, count: 16 })) }, "at most 48 variants"],
        [{ sets: [{ name: "coin", prefix: "a" }], replace: "yes" }, "must be a boolean"],
      ] as const
    ) {
      const outcome = await call(service, "make_sfx", input, metricsPort());

      expect(outcome.ok, JSON.stringify(input)).toBe(false);
      expect(outcome.ok ? "" : outcome.error).toContain(expected);
    }

    expect(service.assets.soundTexts().size).toBe(0);
  });

  it("refuses existing sounds without replace and replaces the whole set with it", async () => {
    const { service } = fixture();
    const port = metricsPort();

    expect((await call(service, "write_sfx", { name: "ui-click", recipe: RECIPE })).ok).toBe(true);

    const refused = await call(service, "make_sfx", { sets: [{ name: "coin", prefix: "ui-click", count: 2 }] }, port);

    expect(refused.ok).toBe(false);
    expect(refused.ok ? "" : refused.error).toContain("replace: true");

    const replaced = await call(service, "make_sfx", { sets: [{ name: "coin", prefix: "ui-click", count: 2 }], replace: true }, port);

    expect(replaced.ok, replaced.ok ? "" : replaced.error).toBe(true);
    expect(service.assets.soundTexts().size).toBe(1);
    expect(service.assets.soundTexts().get("ui-click") ?? "").toContain("zzfx");
  });

  it("stores without metrics when the native runtime is absent", async () => {
    const { service } = fixture();
    const outcome = await call(service, "make_sfx", { sets: [{ name: "laser", prefix: "ui-click", count: 2 }] });

    expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);
    expect(outcome.ok ? outcome.summary : "").toContain("native runtime");

    if (!outcome.ok) {
      throw new Error(outcome.error);
    }

    const data = outcome.data as { metricsMeasured: boolean; sets: Array<{ variants: Array<{ id: string; durationMs: number | null }> }> };

    expect(data?.metricsMeasured).toBe(false);
    expect(data?.sets[0]?.variants[0]?.id).toBe("sfx/ui-click@7:1");
    expect(data?.sets[0]?.variants[0]?.durationMs).toBeNull();
    expect(service.assets.soundTexts().size).toBe(1);
  });
});

describe("the user's sound effect library", () => {
  it("keeps what the SFX tools make, lists it to find_sounds and brings it into another project with set_sound", async () => {
    const library = new SoundEffectLibrary(null, null);
    const tools = (service: ProjectFileService) => AgentToolSetFactory.create({ projectFiles: service, soundEffects: library });

    const run = async (service: ProjectFileService, name: string, input: Record<string, unknown>) =>
      tools(service).find((entry) => entry.name === name)!.handle(input, { contextKey: "test", isCurrent: () => true });

    const first = fixture().service;

    expect((await run(first, "make_sfx", { sets: [{ name: "coin", prefix: "ui-coin", count: 3 }] })).ok).toBe(true);
    expect(library.get("ui-coin")?.source).toMatchObject({ kind: "recipe", seed: 7, count: 3 });

    const other = fixture().service;
    const found = await run(other, "find_sounds", { query: "coin", role: "fx" });
    const sounds = found.ok ? (found.data as { sounds: Array<{ id: string; tier: string }> }).sounds : [];

    expect(sounds).toContainEqual(expect.objectContaining({ id: "sfx/ui-coin@7:1", tier: "user" }));

    const assigned = await run(other, "set_sound", { revision: await revision(other), sounds: [{ track: "pad", preset: "sfx/ui-coin@7:2" }] });

    expect(assigned.ok, assigned.ok ? "" : assigned.error).toBe(true);
    expect(other.assets.soundTexts().has("ui-coin")).toBe(true);
    expect(other.currentSong()?.score ?? "").toContain("sound=sfx/ui-coin@7:2");
  });
});
