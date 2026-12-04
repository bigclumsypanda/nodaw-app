import { describe, expect, it } from "vitest";

import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { DependencyLockReconciler } from "@/Application/Content/Models/DependencyLockReconciler";

import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

const PACK_SCORE = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:1
chords A: I
track t sound=sfz/salamander/grand role=keys
t A line "1"
`;

const PLAIN_SCORE = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:1
chords A: I
track t sound=synth/warm-pad role=pad
t A line "1"
`;

describe("DependencyLockReconciler", () => {
  it("pins a pack any song uses from the installed inventory", () => {
    const catalog = new ContentCatalog([contentPackFixture()]);
    const lock = DependencyLockReconciler.reconcile([PLAIN_SCORE, PACK_SCORE], catalog, []);

    expect(lock).toEqual([{ id: "salamander", version: "3.0.0", hash: "f".repeat(64) }]);
  });

  it("pins and keeps the pack of a scratch clip's record", () => {
    const scratch = `${PLAIN_SCORE}track scr role=fx\nscr A scratch "baby" sample=sfz/salamander/grand\n`;
    const previous = [{ id: "salamander", version: "2.0.0", hash: "a".repeat(64) }];

    expect(DependencyLockReconciler.reconcile([scratch], new ContentCatalog([contentPackFixture()]), [])).toEqual([{ id: "salamander", version: "3.0.0", hash: "f".repeat(64) }]);
    expect(DependencyLockReconciler.reconcile([scratch], ContentCatalog.EMPTY, previous)).toEqual(previous);
  });

  it("keeps a previous entry for a used but missing pack", () => {
    const previous = [{ id: "salamander", version: "2.0.0", hash: "a".repeat(64) }];
    const lock = DependencyLockReconciler.reconcile([PACK_SCORE], ContentCatalog.EMPTY, previous);

    expect(lock).toEqual(previous);
  });

  it("drops unused entries and returns the same instance when unchanged", () => {
    const catalog = new ContentCatalog([contentPackFixture()]);
    const stale = [{ id: "other", version: "1", hash: "b".repeat(64) }];
    const lock = DependencyLockReconciler.reconcile([PLAIN_SCORE], catalog, stale);

    expect(lock).toEqual([]);

    const empty: readonly { id: string; version: string; hash: string }[] = [];

    expect(DependencyLockReconciler.reconcile([PLAIN_SCORE], catalog, empty)).toBe(empty);
  });

  it("retains a dynamic pack lock after uninstall and drops it after the sound is removed", () => {
    const score = PACK_SCORE.replace("sfz/salamander/grand", "sfz/new-strings/violin");
    const previous = [{ id: "new-strings", version: "1.0.0", hash: "c".repeat(64) }];

    expect(DependencyLockReconciler.reconcile([score], ContentCatalog.EMPTY, previous)).toBe(previous);
    expect(DependencyLockReconciler.reconcile([PLAIN_SCORE], ContentCatalog.EMPTY, previous)).toEqual([]);
  });
});
