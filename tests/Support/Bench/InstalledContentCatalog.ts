import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";

import type { InstalledPackManifest } from "./Interfaces/InstalledPackManifest";

export class InstalledContentCatalog
{
  static load(root: string): ContentPackSummary[]
  {
    if (!fs.existsSync(root)) {
      return [];
    }

    const packs: ContentPackSummary[] = [];

    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      const manifestPath = path.join(root, entry.name, "pack.json");

      if (!entry.isDirectory() || !fs.existsSync(manifestPath)) {
        continue;
      }

      packs.push(InstalledContentCatalog.summary(path.join(root, entry.name), fs.readFileSync(manifestPath, "utf8")));
    }

    return packs.sort((left, right) => left.id.localeCompare(right.id));
  }

  // Native pack hash: sha256 of the serde re-serialized manifest, sorted keys; gainDb is f32, so integers keep `.0`.
  static hash(manifest: unknown): string
  {
    return createHash("sha256").update(InstalledContentCatalog.canonical(manifest, null)).digest("hex");
  }

  private static summary(folder: string, text: string): ContentPackSummary
  {
    const manifest = JSON.parse(text) as InstalledPackManifest;
    const instruments = (manifest.instruments ?? []).map((instrument) => ({ ...instrument, gainDb: instrument.gainDb ?? 0 }));

    return {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      revision: manifest.revision ?? null,
      // The native manifest leaves an empty instrument list out of the hash.
      hash: InstalledContentCatalog.hash(instruments.length === 0 ? manifest : { ...manifest, instruments }),
      license: manifest.license,
      instruments,
      models: manifest.models ?? [],
      gear: manifest.gear ?? [],
      fileCount: manifest.files.length,
      bytesTotal: manifest.files.reduce((total, file) => total + file.bytes, 0),
      path: folder,
      error: null,
      warnings: [],
      origin: null,
      library: null,
    };
  }

  private static canonical(value: unknown, key: string | null): string
  {
    if (Array.isArray(value)) {
      return `[${value.map((item) => InstalledContentCatalog.canonical(item, null)).join(",")}]`;
    }

    if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      const fields = Object.keys(record).sort().map((name) => `${JSON.stringify(name)}:${InstalledContentCatalog.canonical(record[name], name)}`);

      return `{${fields.join(",")}}`;
    }

    if (key === "gainDb" && typeof value === "number") {
      const widened = Math.fround(value);

      return Number.isInteger(widened) ? `${widened}.0` : String(widened);
    }

    return JSON.stringify(value);
  }
}
