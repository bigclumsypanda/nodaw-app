import { describe, expect, it, vi } from "vitest";

import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginIndexBuilder } from "@/Application/Plugins/Models/PluginIndexBuilder";
import { PluginPresetSearch } from "@/Application/Plugins/Models/PluginPresetSearch";
import { PresetFingerprinter } from "@/Application/Plugins/Models/PresetFingerprinter";
import { PresetMeasurability } from "@/Application/Plugins/Models/PresetMeasurability";
import type { PluginEffectDescriptors, PluginSoundDescriptors } from "@/Application/Ports/Interfaces/PluginSoundMeasure";
import { TONE_SCAN } from "@test/PluginIndexFixtures";

const DESCRIPTORS: PluginSoundDescriptors = { lufs: -18, centroidHz: 900, attackMs: 5, sustainDb: -3, width: 0.1, noisiness: 0.02, crestDb: 10 };
const TAPE: PluginEffectDescriptors = { levelDb: -2, brightnessOctaves: -0.2, compressionDb: 0, crestDb: 0, width: 0, harmonicsDb: 28, tailDb: 0 };

function noEffects(): Promise<never>
{
  return Promise.reject(new Error("no effect here"));
}

class PendingHost
{
  readonly cancelled: number[] = [];
  readonly asked: string[] = [];
  private readonly pending = new Map<number, (result: PluginSoundDescriptors | Error) => void>();

  describePluginSound(request: { readonly origin?: { readonly key?: string | null } | null }, job: number): Promise<PluginSoundDescriptors>
  {
    this.asked.push(request.origin?.key ?? "");

    return new Promise((resolve, reject) => {
      this.pending.set(job, (result) => (result instanceof Error ? reject(result) : resolve(result)));
    });
  }

  describePluginEffect(): Promise<never>
  {
    return noEffects();
  }

  cancelPluginMeasure(job: number): Promise<void>
  {
    this.cancelled.push(job);
    this.pending.get(job)?.(new Error("the measurement was canceled"));

    return Promise.resolve();
  }

  finish(result: PluginSoundDescriptors | Error = DESCRIPTORS): void
  {
    for (const settle of this.pending.values()) {
      settle(result);
    }

    this.pending.clear();
  }
}

function toneIndex(count: number, version = "1.0.0"): PluginIndex
{
  const presets = Array.from({ length: count }, (_, index) => ({
    ...TONE_SCAN.presets[0]!,
    name: `Tone ${index}`,
    file: `/presets/Tone/${index < count / 2 ? "Pads" : "Leads"}/Tone ${index}.tone`,
    key: `tone-${index}`,
  }));

  const built = PluginIndexBuilder.build([{ ...TONE_SCAN, plugins: [{ ...TONE_SCAN.plugins[0]!, version }], presets }]);
  const index = new PluginIndex();

  index.replace(built.plugins, built.presets);

  return index;
}

async function settled(): Promise<void>
{
  for (let turn = 0; turn < 10; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

describe("PresetFingerprinter", () => {
  it("stop cancels the measurement in flight and stores nothing late", async () => {
    const index = new PluginIndex();
    const built = PluginIndexBuilder.build([TONE_SCAN]);
    const host = new PendingHost();

    index.replace(built.plugins, built.presets);

    const fingerprinter = new PresetFingerprinter(index, host, null, 0);
    const running = fingerprinter.run();

    await Promise.resolve();
    fingerprinter.stop();

    expect(await running).toBe(0);
    expect(host.cancelled).toEqual([1, 2]);
    expect(index.allPresets().every((preset) => preset.descriptors === null)).toBe(true);

    const late = new PendingHost();

    const again = new PresetFingerprinter(
      index,
      {
        describePluginSound: (request, job) => late.describePluginSound(request, job),
        describePluginEffect: noEffects,
        cancelPluginMeasure: () => Promise.resolve(),
      },
      null,
      0,
    );

    const second = again.run();

    await Promise.resolve();
    again.stop();
    late.finish();

    expect(await second).toBe(0);
    expect(index.allPresets().every((preset) => preset.descriptors === null)).toBe(true);
  });

  it("measures a Windows plugin through yabridge only where the agent was shown its presets: every measurement starts Wine", async () => {
    const measured = async (bridge: string | null, shown: readonly string[] = []): Promise<string[]> => {
      const index = new PluginIndex();
      const built = PluginIndexBuilder.build([{ ...TONE_SCAN, bridge }]);
      const asked: string[] = [];

      const host = {
        describePluginSound: (request: { readonly origin?: { readonly key?: string | null } | null }) => Promise.resolve(void asked.push(request.origin?.key ?? "")).then(() => DESCRIPTORS),
        describePluginEffect: noEffects,
        cancelPluginMeasure: () => Promise.resolve(),
      };

      index.replace(built.plugins, built.presets);

      const fingerprinter = new PresetFingerprinter(index, host, null, 0);

      await fingerprinter.run();
      fingerprinter.prioritize(shown);
      await settled();

      return asked;
    };

    expect(await measured(null)).toHaveLength(2);
    expect(await measured("yabridge")).toEqual([]);
    expect(await measured("yabridge", ["plugin/test-tone/loud"])).toEqual(["loud"]);
  });

  it("measures what an effect preset does and ranks it by that", async () => {
    const index = new PluginIndex();
    const tape = { ...TONE_SCAN.plugins[0]!, id: "org.nodaw.test.tape", name: "Test Tape", kind: "effect" as const, features: ["audio-effect"] };

    const built = PluginIndexBuilder.build([{
      ...TONE_SCAN,
      plugins: [tape],
      presets: [
        { name: "Warm Bus", file: "/presets/Tape/Warm Bus.tape", key: "warm", pluginIds: [tape.id], features: [], creators: [], description: null },
        { name: "Clean Bus", file: "/presets/Tape/Clean Bus.tape", key: "clean", pluginIds: [tape.id], features: [], creators: [], description: null },
      ],
    }]);

    const host = {
      describePluginSound: noEffects,
      describePluginEffect: (request: { readonly origin?: { readonly key?: string | null } | null }) =>
        Promise.resolve(request.origin?.key === "warm" ? TAPE : { ...TAPE, harmonicsDb: 0.5, brightnessOctaves: 0 }),
      cancelPluginMeasure: () => Promise.resolve(),
    };

    index.replace(built.plugins, built.presets);
    expect(await new PresetFingerprinter(index, host, null, 0).run()).toBe(2);

    const warm = index.allPresets().find((preset) => preset.loadKey === "warm");

    expect(warm?.effect).toEqual(TAPE);
    expect(warm?.descriptors).toBeNull();
    expect(PluginPresetSearch.search(index, { text: "saturated darker", role: null, limit: 10 }).map((preset) => preset.loadKey)).toEqual(["warm"]);
  });

  it("measures what the agent was shown first, then one preset of each folder in turn, two at a time", async () => {
    const index = toneIndex(6);
    const host = new PendingHost();
    const fingerprinter = new PresetFingerprinter(index, host, null, 0);

    fingerprinter.prioritize(["plugin/test-tone/tone-4"]);

    const running = fingerprinter.run();

    await settled();

    expect(host.asked).toEqual(["tone-4", "tone-3"]);
    expect(fingerprinter.progress().plugins.get(TONE_SCAN.plugins[0]!.id)).toEqual({ measurable: 6, measured: 0, failed: 0, silent: 0, active: true });

    host.finish();
    await settled();

    expect(host.asked.slice(2)).toEqual(["tone-0", "tone-1"]);

    fingerprinter.stop();
    await running;
  });

  it("starts nothing new while the song plays", async () => {
    const host = new PendingHost();
    const fingerprinter = new PresetFingerprinter(toneIndex(4), host, null, 0);

    fingerprinter.setPlaying(true);

    const running = fingerprinter.run();

    await settled();
    expect(host.asked).toEqual([]);

    fingerprinter.setPlaying(false);
    await settled();
    expect(host.asked).toHaveLength(2);

    fingerprinter.stop();
    await running;
  });

  it("remembers a failed preset in the store and tries it again only on another plugin version or an edited file", async () => {
    const failures: string[] = [];

    const repository = {
      load: vi.fn(),
      replace: vi.fn(),
      saveDescriptors: () => Promise.resolve(),
      saveEffect: () => Promise.resolve(),
      saveFailure: (id: string) => Promise.resolve(void failures.push(id)),
      forgetMeasurement: () => Promise.resolve(),
    };

    const index = toneIndex(1);

    const failing = {
      describePluginSound: () => Promise.reject(new Error("plugin org.nodaw.test.tone crashed or stopped responding")),
      describePluginEffect: noEffects,
      cancelPluginMeasure: () => Promise.resolve(),
    };

    await new PresetFingerprinter(index, failing, repository, 0).run();

    const failed = index.allPresets()[0]!;

    expect(failed.failure).toMatchObject({ pluginVersion: "1.0.0", reason: "plugin org.nodaw.test.tone crashed or stopped responding" });
    expect(failures).toEqual([failed.id]);
    expect(PluginPresetSearch.search(index, { text: "", role: null, limit: 10 })).toEqual([]);

    let asked = 0;
    const counting = { describePluginSound: () => Promise.resolve(void (asked += 1)).then(() => DESCRIPTORS), describePluginEffect: noEffects, cancelPluginMeasure: () => Promise.resolve() };
    const same = toneIndex(1);
    const updated = toneIndex(1, "1.1.0");

    same.replace(same.allPlugins(), [failed]);
    updated.replace(updated.allPlugins(), [failed]);

    await new PresetFingerprinter(same, counting, null, 0).run();
    expect(asked).toBe(0);

    await new PresetFingerprinter(updated, counting, null, 0).run();
    expect(asked).toBe(1);

    const edited = toneIndex(1);

    edited.replace(edited.allPlugins(), [{ ...failed, fileStamp: "512:2" }]);
    await new PresetFingerprinter(edited, counting, null, 0).run();
    expect(asked).toBe(2);

    await new PresetFingerprinter(same, counting, null, 0).retry(TONE_SCAN.plugins[0]!.id);
    await settled();
    expect(asked).toBe(3);
    expect(same.allPresets()[0]).toMatchObject({ descriptors: DESCRIPTORS });
    expect(same.allPresets()[0]?.failure).toBeUndefined();
  });

  it("measures presets that measured silent again when the user asks: a host fault can leave a plugin's presets so", async () => {
    const index = toneIndex(1);
    const silent = index.allPresets()[0]!;
    let asked = 0;
    const host = { describePluginSound: () => Promise.resolve(void (asked += 1)).then(() => DESCRIPTORS), describePluginEffect: noEffects, cancelPluginMeasure: () => Promise.resolve() };

    index.replace(index.allPlugins(), [{ ...silent, descriptors: { ...DESCRIPTORS, lufs: null } }]);

    const fingerprinter = new PresetFingerprinter(index, host, null, 0);

    await fingerprinter.run();
    expect(asked).toBe(0);
    expect(PresetMeasurability.silent(index, index.allPresets()[0]!)).toBe(true);

    await fingerprinter.retry(TONE_SCAN.plugins[0]!.id);
    await settled();
    expect(asked).toBe(1);
    expect(index.allPresets()[0]).toMatchObject({ descriptors: DESCRIPTORS });
  });

  it("keeps a passing failure to this session: the preset is still offered and measured next time", async () => {
    const index = toneIndex(1);
    const busy = { describePluginSound: () => Promise.reject(new Error("at most 8 plugin instances run at once")), describePluginEffect: noEffects, cancelPluginMeasure: () => Promise.resolve() };

    await new PresetFingerprinter(index, busy, null, 0).run();

    expect(index.allPresets()[0]?.failure).toBeUndefined();
    expect(PluginPresetSearch.search(index, { text: "", role: null, limit: 10 })).toHaveLength(1);
  });

  it("measures an edited preset file again in the same session, even once its plugin gave up", async () => {
    const index = toneIndex(3);
    let failing = true;

    const host = {
      describePluginSound: () => (failing ? Promise.reject(new Error("render failed: no output")) : Promise.resolve(DESCRIPTORS)),
      describePluginEffect: noEffects,
      cancelPluginMeasure: () => Promise.resolve(),
    };

    const fingerprinter = new PresetFingerprinter(index, host, null, 0);
    const measured = (): number => index.allPresets().filter((preset) => preset.descriptors !== null).length;

    await fingerprinter.run();
    failing = false;
    await fingerprinter.run();
    expect(measured()).toBe(0);

    index.replace(index.allPlugins(), index.allPresets().map((preset) => ({ ...preset, fileStamp: "2048:7" })));
    await fingerprinter.run();
    expect(measured()).toBe(3);
  });

  it("drops a measurement of a file that changed while it was measured", async () => {
    const index = toneIndex(1);
    const host = new PendingHost();
    const fingerprinter = new PresetFingerprinter(index, host, null, 0);
    const running = fingerprinter.run();

    await settled();
    index.replace(index.allPlugins(), index.allPresets().map((preset) => ({ ...preset, fileStamp: "2048:7" })));
    host.finish();
    await settled();
    expect(index.allPresets()[0]?.descriptors).toBeNull();

    host.finish();
    await settled();
    fingerprinter.stop();
    await running;
    expect(index.allPresets()[0]?.descriptors).toEqual(DESCRIPTORS);
  });
});
