#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TARGET = path.join(ROOT, "src-tauri", "resources", "content-index.json");
const TAGGED_RELEASE = /^https:\/\/[^/]+\/[^/]+\/[^/]+\/releases\/download\/(?!latest\/)[^/]+\//u;
const PINNED_COMMIT = /^https:\/\/[^?#]*\/[0-9a-f]{40}\//u;

const source = process.argv[2];

if (source === undefined) {
  throw new Error("usage: pnpm content:bundle-index <published content-index.json>");
}

const index = JSON.parse(fs.readFileSync(source, "utf8"));

if (index.format?.id !== "nodaw/content-index" || index.format?.version !== 1 || !Array.isArray(index.packs)) {
  throw new Error(`${source} is not a content index (format nodaw/content-index, version 1)`);
}

const untagged = index.packs.flatMap((pack) =>
  [...(pack.parts ?? []), ...(pack.demo === undefined ? [] : [pack.demo])].filter((file) => !TAGGED_RELEASE.test(file.url)).map((file) => `${pack.id}: ${file.url}`)
);
const unpinned = index.packs.flatMap((pack) => Object.values(pack.sources ?? {}).flat().filter((url) => !TAGGED_RELEASE.test(url) && !PINNED_COMMIT.test(url)).map((url) => `${pack.id}: ${url}`));

if (untagged.length > 0 || unpinned.length > 0) {
  throw new Error(`every part must come from a tagged release, and every model file from one or a pinned commit:\n${[...untagged, ...unpinned].join("\n")}`);
}

fs.writeFileSync(TARGET, `${JSON.stringify(index, null, 2)}\n`);
console.log(`[content] bundled ${index.packs.length} packs into ${path.relative(ROOT, TARGET)}`);
