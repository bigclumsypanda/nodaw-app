import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { InstalledContentCatalog } from "./InstalledContentCatalog";

// Pinned by `pack_hash_matches_the_pinned_cross_language_fixture` in src-tauri/src/content/manifest.rs.
const NATIVE_FIXTURE_HASH = "d27f0f4345d6ad2cef7eb6cc0d528f6a81a2c8070259061257e0e1893c6fb724";

describe("InstalledContentCatalog", () => {
  it("lists a pack with the same hash the native ContentStore pins", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "nodaw-content-"));

    try {
      fs.mkdirSync(path.join(root, "hash-fixture"));
      fs.copyFileSync(path.join(__dirname, "Fixtures", "pack-manifest.fixture.json"), path.join(root, "hash-fixture", "pack.json"));

      const [pack] = InstalledContentCatalog.load(root);

      expect(pack?.hash).toBe(NATIVE_FIXTURE_HASH);
      expect(pack?.instruments.map((instrument) => instrument.gainDb)).toEqual([1.3, 0]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
