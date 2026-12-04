import { describe, expect, it, vi } from "vitest";

import type { StudioSetupTargets } from "@/Application/Content/Interfaces/StudioSetupTargets";
import { StudioSetupRunner } from "@/Application/Content/Models/StudioSetupRunner";

function targets(failing: ReadonlySet<string> = new Set()): StudioSetupTargets & { readonly installed: string[]; readonly saved: (readonly string[])[] }
{
  const installed: string[] = [];
  const saved: (readonly string[])[] = [];

  return {
    installed,
    saved,
    downloadPack: (id) => {
      if (failing.has(id)) {
        return Promise.reject(new Error(`${id} failed`));
      }

      installed.push(`pack:${id}`);

      return Promise.resolve("installed");
    },
    installPlugin: (id) => {
      installed.push(`plugin:${id}`);

      return Promise.resolve("installed");
    },
    cancelPack: vi.fn(() => Promise.resolve()),
    cancelPlugin: vi.fn(() => Promise.resolve()),
    listenForPackProgress: () => Promise.resolve(() => undefined),
    listenForPluginProgress: () => Promise.resolve(() => undefined),
    savePending: ({ keys }) => Promise.resolve(void saved.push(keys)),
  };
}

describe("StudioSetupRunner", () => {
  it("installs one item after another, saving what is left before each", async () => {
    const target = targets();
    const runner = new StudioSetupRunner(target);

    await runner.start(["pack:keys", "plugin:reverb"], false);

    expect(target.installed).toEqual(["pack:keys", "plugin:reverb"]);
    expect(target.saved).toEqual([["pack:keys", "plugin:reverb"], ["plugin:reverb"], []]);
    expect([...runner.snapshot().items.values()].every((status) => status.state === "done")).toBe(true);
    expect(runner.snapshot().running).toBe(false);
  });

  it("goes on past a failure and installs it on a retry", async () => {
    const failing = new Set(["drums"]);
    const target = targets(failing);
    const runner = new StudioSetupRunner(target);

    await runner.start(["pack:drums", "pack:bass"], false);

    expect(runner.snapshot().items.get("pack:drums")).toMatchObject({ state: "failed", error: "drums failed" });
    expect(runner.snapshot().items.get("pack:bass")?.state).toBe("done");

    failing.clear();
    await runner.retry("pack:drums");

    expect(runner.snapshot().items.get("pack:drums")?.state).toBe("done");
  });

  it("stops the item in progress, keeps it for a resume in the dialog and not for the next launch", async () => {
    const target = targets();
    let finish: ((outcome: "installed" | "cancelled") => void) | null = null;

    const runner = new StudioSetupRunner({
      ...target,
      downloadPack: (id, accepted) => {
        if (finish !== null) {
          return target.downloadPack(id, accepted);
        }

        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    });

    const running = runner.start(["pack:piano", "plugin:reverb"], false);

    await vi.waitFor(() => expect(runner.snapshot().items.get("pack:piano")?.state).toBe("running"));
    await runner.cancel();
    (finish as ((outcome: "installed" | "cancelled") => void) | null)?.("cancelled");
    await running;

    expect(target.installed).toEqual([]);
    expect(runner.snapshot().items.get("pack:piano")?.state).toBe("stopped");
    expect(runner.snapshot().stopped).toBe(true);
    expect(target.saved.at(-1)).toEqual([]);

    runner.clearFinished();

    expect(runner.snapshot().items.get("pack:piano")?.state).toBe("stopped");

    await runner.retry("pack:piano");

    expect(target.installed).toEqual(["pack:piano", "plugin:reverb"]);
  });

  it("starts over from a stopped run without its hidden queue", async () => {
    const target = targets();
    let finish: ((outcome: "installed" | "cancelled") => void) | null = null;

    const runner = new StudioSetupRunner({
      ...target,
      downloadPack: (id, accepted) => {
        if (finish !== null) {
          return target.downloadPack(id, accepted);
        }

        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    });

    const running = runner.start(["pack:piano", "plugin:reverb"], false);

    await vi.waitFor(() => expect(runner.snapshot().items.get("pack:piano")?.state).toBe("running"));
    await runner.cancel();
    (finish as ((outcome: "installed" | "cancelled") => void) | null)?.("cancelled");
    await running;

    runner.abandon();

    expect(runner.snapshot()).toMatchObject({ running: false, stopped: false });
    expect(runner.snapshot().items.size).toBe(0);

    await runner.start(["pack:drums"], false);

    expect(target.installed).toEqual(["pack:drums"]);
  });
});
