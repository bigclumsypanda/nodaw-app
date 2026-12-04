import { describe, expect, it } from "vitest";

import type { ContentInventory } from "@/Domain/Project/Interfaces/ContentInventory";
import { DependencyReport } from "@/Domain/Project/Models/DependencyReport";

function inventory(entries: Record<string, { version: string; hash: string }>): ContentInventory
{
  return {
    lookup: (id) => entries[id] === undefined ? null : { id, ...entries[id] },
  };
}

describe("DependencyReport", () => {
  const lock = [
    { id: "sfz/vcsl/upright", version: "1.0.0", hash: "sha256:aa" },
    { id: "naked-drums", version: "2.1.0", hash: "sha256:bb" },
  ];

  it("reports nothing when every locked dependency matches", () => {
    const report = DependencyReport.missing(
      lock,
      inventory({
        "sfz/vcsl/upright": { version: "1.0.0", hash: "sha256:aa" },
        "naked-drums": { version: "2.1.0", hash: "sha256:bb" },
      }),
    );

    expect(report).toEqual([]);

    expect(DependencyReport.isSatisfied(
      lock,
      inventory({
        "sfz/vcsl/upright": { version: "1.0.0", hash: "sha256:aa" },
        "naked-drums": { version: "2.1.0", hash: "sha256:bb" },
      }),
    )).toBe(true);
  });

  it("lists missing, version-mismatched and hash-mismatched entries explicitly", () => {
    const report = DependencyReport.missing(
      lock,
      inventory({
        "sfz/vcsl/upright": { version: "0.9.0", hash: "sha256:aa" },
        "naked-drums": { version: "2.1.0", hash: "sha256:changed" },
      }),
    );

    expect(report).toHaveLength(2);
    expect(report[0]).toEqual({ id: "sfz/vcsl/upright", expectedVersion: "1.0.0", expectedHash: "sha256:aa", state: "version-mismatch" });
    expect(report[1]).toEqual({ id: "naked-drums", expectedVersion: "2.1.0", expectedHash: "sha256:bb", state: "hash-mismatch" });

    const missing = DependencyReport.missing(lock, inventory({}));
    expect(missing.map((issue) => issue.state)).toEqual(["missing", "missing"]);
    expect(DependencyReport.isSatisfied(lock, inventory({}))).toBe(false);
  });

  it("does not compare hashes that either side leaves empty", () => {
    const report = DependencyReport.missing([{ id: "patch/x", version: "1", hash: "" }], inventory({ "patch/x": { version: "1", hash: "sha256:anything" } }));

    expect(report).toEqual([]);
  });
});
