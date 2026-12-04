import { describe, expect, it, vi } from "vitest";

import { ProjectEditLock } from "@/Application/Projects/ProjectFiles/Models/ProjectEditLock";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

describe("ProjectEditLock", () => {
  it("holds while any holder of a reason holds, tells listeners only of changes and releases once per holder", () => {
    const lock = new ProjectEditLock();
    const listener = vi.fn();

    lock.subscribe(listener);

    const playing = lock.acquire("playback");
    const before = lock.state();
    const turn = lock.acquire("agent");
    const secondTurn = lock.acquire("agent");

    expect(before).toEqual({ locked: true, playback: true, agent: false });
    expect(lock.state()).toEqual({ locked: true, playback: true, agent: true });
    expect(listener).toHaveBeenCalledTimes(2);

    turn();
    turn();
    expect(lock.state().agent).toBe(true);

    secondTurn();
    playing();
    expect(lock.state()).toEqual({ locked: false, playback: false, agent: false });
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it("makes Undo and Redo wait while it holds", () => {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    service.createProject("Lock");
    service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");
    service.applyScoreTransaction([{ kind: "setChords", section: "A", variant: null, symbols: ["i7", "V7"] }]);

    const edited = service.activeSong().score;
    const release = service.editLock.acquire("playback");

    service.undo();
    expect(service.activeSong().score).toBe(edited);

    release();
    service.undo();
    expect(service.activeSong().score).toBe(EXAMPLE_SCORE);
  });
});
