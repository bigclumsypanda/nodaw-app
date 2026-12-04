import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

async function call(name: string, input: Record<string, unknown>)
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Shelves");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  const found = AgentToolSetFactory.create({ projectFiles: service }).find((entry) => entry.name === name);

  if (found === undefined) {
    throw new Error(`missing tool ${name}`);
  }

  return found.handle(input, { contextKey: "test", isCurrent: () => true });
}

describe("sound shelves for the agent", () => {
  it("browses the library like folders and names the shelves when a path is wrong", async () => {
    const top = await call("browse_sounds", {});
    const pads = await call("browse_sounds", { path: "synths/pads", limit: 3 });
    const wrong = await call("browse_sounds", { path: "violins" });

    expect(top.ok ? JSON.stringify(top.data) : "").toContain('"path":"keys"');
    expect(pads.ok ? pads.summary : "").toMatch(/^Sounds 1–3 of \d+ in `synths\/pads`; more with offset=3\.$/u);
    expect(wrong.ok ? "" : wrong.error).toContain("No shelf `violins`. Top shelves: drums,");
  });

  it("lists what a track could switch to and tells one library sound in full", async () => {
    const alternatives = await call("find_sounds", { track: "pad", limit: 3 });
    const data = alternatives.ok ? (alternatives.data as { playing: { id: string; shelf: string }; similar: unknown[]; sameRole: unknown[] }) : null;

    expect(data?.playing).toMatchObject({ id: "synth/warm-pad", shelf: "synths/pads" });
    expect(data?.sameRole.length).toBeGreaterThan(0);

    const details = await call("find_sounds", { details: true, sound: "synth/warm-pad" });

    expect(details.ok ? details.data : null).toMatchObject({ id: "synth/warm-pad", shelf: "synths/pads", roles: ["pad"] });

    const missing = await call("find_sounds", { track: "violin" });

    expect(missing.ok ? "" : missing.error).toBe("No track or layer `violin`; get_song lists them.");
  });
});
