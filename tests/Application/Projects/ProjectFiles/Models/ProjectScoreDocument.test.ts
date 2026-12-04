import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function seededService(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  service.createProject("Transactions");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  return service;
}

const SET_PATTERN: ScoreCommand = { kind: "setClip", address: { track: "lead", section: "B", occurrence: null, variant: null }, patch: { pattern: "1 - - -" } };
const SET_CHORDS: ScoreCommand = { kind: "setChords", section: "A", variant: null, symbols: ["i7", "V7"] };

describe("ProjectFileService score transactions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("records a whole batch as exactly one Undo step and redoes it", () => {
    const service = seededService();
    const result = service.applyScoreTransaction([SET_PATTERN, SET_CHORDS]);

    expect(result.ok).toBe(true);
    expect(service.activeSong().score).toContain('lead B melody "1 - - -"');
    expect(service.activeSong().score).toContain("chords A: i7 | V7");

    service.undo();
    expect(service.activeSong().score).toBe(EXAMPLE_SCORE);

    service.redo();
    expect(service.activeSong().score).toContain("chords A: i7 | V7");
  });

  it("commits nothing when a batch fails", () => {
    const service = seededService();
    const failed = service.applyScoreTransaction([SET_PATTERN, { kind: "setChords", section: "ZZ", variant: null, symbols: ["i7"] }]);

    expect(failed.ok).toBe(false);
    expect(service.activeSong().score).toBe(EXAMPLE_SCORE);

    expect(service.applyScoreTransaction([SET_CHORDS]).ok).toBe(true);
    service.undo();
    expect(service.activeSong().score).toBe(EXAMPLE_SCORE);
  });

  it("pins content packs a transaction starts using, in the same Undo step", () => {
    const service = seededService();

    service.setContentProvider(() => new ContentCatalog([contentPackFixture()]));

    const setSound: ScoreCommand = { kind: "setTrack", track: "lead", sound: "sfz/salamander/grand" };

    expect(service.applyScoreTransaction([setSound]).ok).toBe(true);
    expect(service.get().dependencies).toEqual([{ id: "salamander", version: "3.0.0", hash: "f".repeat(64) }]);

    service.undo();
    expect(service.get().dependencies).toEqual([]);
  });

  it("refuses stale agent writes and returns the fresh revision otherwise", () => {
    const service = seededService();
    const staleRevision = service.scores.revision;

    expect(service.applyScoreTransaction([SET_CHORDS]).ok).toBe(true);

    const stale = service.applyScoreTransaction([SET_PATTERN], { source: "agent", expectedRevision: staleRevision });
    expect(stale.ok).toBe(false);
    expect(stale.ok ? false : stale.conflict).toBe(true);
    expect(service.activeSong().score).toContain("chords A: i7 | V7");

    const fresh = service.applyScoreTransaction([SET_PATTERN], { source: "agent", expectedRevision: service.scores.revision });
    expect(fresh.ok).toBe(true);

    if (fresh.ok) {
      expect(fresh.revision).toBe(service.scores.revision);
    }
  });

  it("keeps an agent read valid across the user's volume moves, but not across another edit", () => {
    const service = seededService();
    const read = service.scores.revision;

    expect(service.applyScoreTransaction([{ kind: "setMix", track: "lead", params: { level: -4 } }]).ok).toBe(true);
    expect(service.applyScoreTransaction([{ kind: "setMix", track: "pad", params: { level: 2 } }]).ok).toBe(true);
    expect(service.scores.settledRevision).toBe(read);

    const applied = service.applyScoreTransaction([SET_PATTERN], { source: "agent", expectedRevision: read });

    expect(applied.ok).toBe(true);
    expect(service.activeSong().score).toMatch(/lead space=0.35 brightness=0.6 level=-4/u);

    const next = service.scores.revision;

    expect(service.applyScoreTransaction([SET_CHORDS]).ok).toBe(true);

    const stale = service.applyScoreTransaction([{ kind: "setMix", track: "lead", params: { level: 0 } }], { source: "agent", expectedRevision: next });

    expect(stale.ok ? false : stale.conflict).toBe(true);
  });

  it("holds agent writes while an interactive session owns the document and never blocks the user", () => {
    const service = seededService();
    service.scores.setAgentGate(true);

    const held = service.applyScoreTransaction([SET_PATTERN], { source: "agent", expectedRevision: service.scores.revision });
    expect(held.ok).toBe(false);
    expect(held.ok ? false : held.held).toBe(true);

    expect(service.applyScoreTransaction([SET_CHORDS]).ok).toBe(true);

    service.scores.setAgentGate(false);
    const released = service.applyScoreTransaction([SET_PATTERN], { source: "agent", expectedRevision: service.scores.revision });
    expect(released.ok).toBe(true);
  });
});
