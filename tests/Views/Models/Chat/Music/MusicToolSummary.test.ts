import { describe, expect, it } from "vitest";

import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";
import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { MusicToolSummary } from "@/Views/Models/Chat/Music/MusicToolSummary";
import { fakeMusicToolPipeline } from "@test/Fakes/FakeMusicToolPipeline";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function seeded(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Mix summary");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  return service;
}

function activityFromEvents(events: readonly NoDawAgentEvent[]): ChatToolActivity
{
  const requested = events.find((event) => event.type === "tool-requested");
  const result = events.find((event) => event.type === "tool-result");

  return {
    toolCallId: "call-mix",
    toolName: "set_mix",
    kind: "mutation",
    status: "succeeded",
    input: requested?.type === "tool-requested" ? requested.input ?? null : null,
    output: result?.type === "tool-result" ? result.output ?? null : null,
    summary: result?.type === "tool-result" ? result.summary ?? null : null,
    detail: null,
    revision: 1,
    operationId: "op-1",
    durationMs: 0,
    affectedIds: [],
    preview: null,
  };
}

describe("MusicToolSummary from real sanitised tool payloads", () => {
  it("names the applied set_mix change instead of the omitted nested value", async () => {
    const service = seeded();
    const { executor, events } = fakeMusicToolPipeline(service);

    const outcome = await executor.execute("set_mix", {
      revision: service.scores.revision,
      mix: [{ track: "pad", params: { level: -6 } }],
    }, "call-mix");

    expect(outcome.ok, outcome.ok ? "" : outcome.error).toBe(true);

    const activity = activityFromEvents(events);

    expect(activity.input).toContain('"level":-6');
    expect(activity.output).toContain('"level":-6');
    expect(MusicToolSummary.line(activity)).toBe("Mix: pad -6 dB");

    expect(MusicToolSummary.line({ ...activity, input: null })).toBe("Mix: pad -6 dB");
    expect(MusicToolSummary.line({ ...activity, output: null })).toBe("Mix: pad -6 dB");
  });
});
