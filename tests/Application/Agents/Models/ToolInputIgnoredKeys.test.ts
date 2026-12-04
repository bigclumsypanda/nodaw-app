import { describe, expect, it } from "vitest";

import { ToolInputIgnoredKeys } from "@/Application/Agents/Models/ToolInputIgnoredKeys";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { NoDawToolExecutorFactory } from "@/Application/Agents/Tools/NoDawToolExecutorFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

const SCHEMA = {
  type: "object",
  properties: {
    tracks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          id: { type: "string" },
          layer: { type: "object", additionalProperties: false, properties: { parent: { type: "string" }, level: { type: "integer" } } },
          clips: { type: "array", items: { type: "object", additionalProperties: false, properties: { params: { type: "object" } } } },
        },
      },
    },
  },
};

describe("ToolInputIgnoredKeys", () => {
  it("names the keys a closed object of the schema does not take, and leaves open ones alone", () => {
    const input = { tracks: [{ id: "pad", layer: { parent: "keys", level: 2, articulation: "pizzicato" }, clips: [{ params: { anything: 1 }, repeat: 2 }] }] };

    expect(ToolInputIgnoredKeys.find(input, SCHEMA)).toEqual(["tracks[0].layer.articulation", "tracks[0].clips[0].repeat"]);
    expect(ToolInputIgnoredKeys.find({ tracks: [{ id: "pad", clips: [{ params: { x: 1 } }] }] }, SCHEMA)).toEqual([]);
  });

  it("says so in a successful result's summary only", () => {
    expect(ToolInputIgnoredKeys.note({ ok: true, summary: "1 change." }, ["tracks[0].layer.articulation"])).toEqual({
      ok: true,
      summary: "1 change. Ignored, this tool does not take them: tracks[0].layer.articulation; see its input schema.",
    });

    expect(ToolInputIgnoredKeys.note({ ok: false, error: "no" }, ["x.y"])).toEqual({ ok: false, error: "no" });
  });

  it("is said by the shared executor, chat and MCP alike", async () => {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    service.createProject("Ignored keys");
    service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

    const executor = NoDawToolExecutorFactory.create(AgentToolSetFactory.create({ projectFiles: service }), {
      contextKey: "test",
      isCurrent: () => true,
      getStepNumber: () => 1,
      scoreRevision: () => service.scores.revision,
      emit: () => undefined,
      createBase: () => ({ agentId: "test", mode: "music-assistant", contextKey: "test", turnId: "t1" }),
    });

    const outcome = await executor.execute("set_song", { header: { tempo: 100, bpm: 100 } }, "c1");

    expect(outcome.ok ? outcome.summary : "").toContain("Ignored, this tool does not take them: header.bpm");
  });
});
