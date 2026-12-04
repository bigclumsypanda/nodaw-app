import { describe, expect, it } from "vitest";

import type { ProjectAgentRunner } from "@/Application/Agents/Interfaces/ProjectAgentRunner";
import type { ProjectAgentTurnOutcome } from "@/Application/Agents/Interfaces/ProjectAgentTurnOutcome";
import type { ProjectAgentTurnRequest } from "@/Application/Agents/Interfaces/ProjectAgentTurnRequest";
import { ProjectEditLock } from "@/Application/Projects/ProjectFiles/Models/ProjectEditLock";
import { EditLockingAgentRunner } from "@/Views/Models/Chat/Runtime/EditLockingAgentRunner";

const REQUEST: ProjectAgentTurnRequest = {
  chatId: "chat-lock",
  prompt: "write a bass line",
  profileId: "profile-1",
  modelId: "model-1",
  images: [],
  history: [],
  signal: new AbortController().signal,
  onEvent: () => undefined,
};

const OUTCOME: ProjectAgentTurnOutcome = { runId: "run-lock", result: { outcome: "completed", finalText: "", steps: [], committedOperationIds: [], eventsDelivered: 0 } };

function runner(turn: (lock: ProjectEditLock) => Promise<ProjectAgentTurnOutcome>, lock: ProjectEditLock): ProjectAgentRunner
{
  return { kind: "pi", contextKeyFor: () => null, switchContext: () => undefined, abort: () => undefined, runTurn: () => turn(lock) };
}

describe("EditLockingAgentRunner", () => {
  it("holds the agent lock for the whole turn and lets go when it ends or fails", async () => {
    const lock = new ProjectEditLock();
    const seen: boolean[] = [];

    const finishing = new EditLockingAgentRunner(
      runner((held) => {
        seen.push(held.state().agent);

        return Promise.resolve(OUTCOME);
      }, lock),
      lock,
    );

    await expect(finishing.runTurn(REQUEST)).resolves.toBe(OUTCOME);
    expect(seen).toEqual([true]);
    expect(lock.state().locked).toBe(false);

    const failing = new EditLockingAgentRunner(runner(() => Promise.reject(new Error("provider down")), lock), lock);

    await expect(failing.runTurn(REQUEST)).rejects.toThrow("provider down");
    expect(lock.state().locked).toBe(false);
  });
});
