import { describe, expect, it, vi } from "vitest";

import { FreePluginInstaller } from "@/Application/Plugins/Models/FreePluginInstaller";
import type { FreePluginEntry } from "@/Application/Ports/Interfaces/FreePluginEntry";
import { FakePluginInstall } from "@test/Fakes/FakePluginInstall";

const REVERB: FreePluginEntry = {
  id: "installer-reverb",
  name: "Reverb",
  vendor: "Someone",
  version: "2.0",
  kind: "effect",
  about: "A reverb.",
  licence: "GPL-3.0",
  licenceUrl: null,
  homepage: "https://example.org",
  bytes: 1000,
  installed: null,
  compatible: true,
};

describe("FreePluginInstaller", () => {
  it("follows an install's progress, then reads the catalog again and rescans", async () => {
    const port = new FakePluginInstall();
    const rescan = vi.fn(() => Promise.resolve());
    const installer = new FreePluginInstaller(port, rescan);

    port.entries = [REVERB];
    await installer.load();

    const running = installer.install(REVERB.id, false);

    expect(installer.snapshot().running[REVERB.id]).toBeNull();
    installer.progress({ id: REVERB.id, phase: "download", done: 500, total: 1000 });
    installer.progress({ id: "other", phase: "download", done: 1, total: 2 });
    expect(installer.snapshot().running[REVERB.id]?.done).toBe(500);
    expect(Object.keys(installer.snapshot().running)).toEqual([REVERB.id]);

    port.finish();
    await running;

    expect(installer.snapshot().running).toEqual({});
    expect(installer.snapshot().entries[0]?.installed).toBe("2.0");
    expect(rescan).toHaveBeenCalledOnce();
  });

  it("keeps a failure per plugin until it is tried again", async () => {
    const port = new FakePluginInstall();
    const installer = new FreePluginInstaller(port, () => Promise.resolve());

    port.failure = new Error("the download does not match its checksum");

    const failed = installer.install(REVERB.id, false);

    port.finish();
    await failed;

    expect(installer.snapshot().errors[REVERB.id]).toContain("checksum");

    port.failure = null;

    const retried = installer.install(REVERB.id, false);

    expect(installer.snapshot().errors[REVERB.id]).toBeUndefined();
    port.finish();
    await retried;
  });

  it("shows no failure for an install the user canceled", async () => {
    const port = new FakePluginInstall();
    const installer = new FreePluginInstaller(port, () => Promise.resolve());
    const running = installer.install(REVERB.id, false);

    await installer.cancel(REVERB.id);
    port.failure = new Error("install canceled");
    port.finish();
    await running;

    expect(installer.snapshot().errors).toEqual({});
    expect(port.calls).toEqual([`install:${REVERB.id}:false`, `cancel:${REVERB.id}`]);
  });
});
