import { afterEach, describe, expect, it, vi } from "vitest";

import type { NoDawBoundTool } from "@/Application/Agents/Interfaces/NoDawBoundTool";
import { StudioReadinessGate } from "@/Application/Agents/Models/StudioReadinessGate";
import type { StudioState } from "@/Application/Audio/Interfaces/StudioState";
import type { StudioReadiness } from "@/Application/Audio/Models/StudioReadiness";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";

function tool(name: string, handle: NoDawBoundTool["handle"]): NoDawBoundTool
{
  return { name, kind: "read", description: name, inputSchema: { type: "object" }, validate: (input) => ({ ok: true, value: input as Record<string, unknown> }), handle };
}

function studio(states: StudioState[]): { readonly studio: StudioReadiness; readonly playLive: ReturnType<typeof vi.fn>; readonly whenReady: ReturnType<typeof vi.fn> }
{
  const playLive = vi.fn();
  const whenReady = vi.fn(() => Promise.resolve(states.shift() ?? { phase: "ready", done: 0, total: 0 }));
  const fake = { whenReady, playLive } as unknown as StudioReadiness;

  return { studio: fake, playLive, whenReady };
}

const PROJECT_FILES = {
  current: () => ({ id: "p-gate" }),
  currentSong: () => ({ id: "s1" }),
} as unknown as Pick<ProjectFileService, "current" | "currentSong">;

const CONTEXT = { contextKey: "gate", isCurrent: () => true };

describe("StudioReadinessGate", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("refuses an edit while the song still loads, changing nothing", async () => {
    const handle = vi.fn(() => Promise.resolve({ ok: true as const, summary: "written" }));
    const { studio: fake } = studio([{ phase: "plugins", done: 1, total: 4 }]);
    const [gated] = StudioReadinessGate.wrap([tool("write_tracks", handle)], fake, PROJECT_FILES);

    const outcome = await gated!.handle({}, CONTEXT);

    expect(outcome).toEqual({ ok: false, error: "NoDAW is still starting the song's plugins (1 of 4 ready); nothing was changed. Call the tool again in a few seconds." });
    expect(handle).not.toHaveBeenCalled();
  });

  it("plays the opening's tracks live for an edit that waited for them, then runs it", async () => {
    const handle = vi.fn(() => Promise.resolve({ ok: true as const, summary: "written" }));
    const { studio: fake, playLive } = studio([{ phase: "tracks", done: 2, total: 9 }]);
    const [gated] = StudioReadinessGate.wrap([tool("set_mix", handle)], fake, PROJECT_FILES);

    await expect(gated!.handle({}, CONTEXT)).resolves.toEqual({ ok: true, summary: "written" });
    expect(playLive).toHaveBeenCalledOnce();
  });

  it("runs reads and song lists at once and renders after their wait", async () => {
    const { studio: fake, whenReady } = studio([{ phase: "song", done: 0, total: 0 }]);
    const handle = vi.fn(() => Promise.resolve({ ok: true as const }));
    const [read, list, listen] = StudioReadinessGate.wrap([tool("get_song", handle), tool("songs", handle), tool("listen", handle)], fake, PROJECT_FILES);

    await read!.handle({}, CONTEXT);
    await list!.handle({ action: "list" }, CONTEXT);
    await listen!.handle({}, CONTEXT);

    expect(whenReady).toHaveBeenCalledOnce();
    expect(handle).toHaveBeenCalledTimes(3);
  });
});
