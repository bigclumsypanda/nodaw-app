#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

import { publishContentIndex } from "./content/build/content-index.mjs";
import { GearPackBuilder } from "./content/build/gear-pack-builder.mjs";
import { buildGmPack } from "./content/build/gm-pack.mjs";
import { ModelPackBuilder } from "./content/build/model-pack-builder.mjs";
import { prepareNoteLibraries } from "./content/build/note-library.mjs";
import { OneShotPackBuilder } from "./content/build/oneshot-pack-builder.mjs";
import { PackBuilder } from "./content/build/pack-builder.mjs";
import { installPack } from "./content/build/pack-files.mjs";
import { extractSource } from "./content/build/source-archive.mjs";
import { CONTENT_PACKS, CONTENT_SOURCES } from "./content/catalog/index.mjs";
import { MODEL_PACKS } from "./content/catalog/models.mjs";
import { desktopContentRoot } from "./content/content-root.mjs";
import { GM_SOURCE } from "./content/gm-catalog.mjs";

const args = process.argv.slice(2);
const selection = args.includes("--all") ? null : (option("--only")?.split(",") ?? null);
const root = path.resolve(option("--dir") ?? path.join(os.homedir(), ".cache", "nodaw", "content"));
const installRoot = args.includes("--install") ? path.resolve(process.env["NODAW_CONTENT_DIR"] ?? desktopContentRoot()) : null;
const publishRoot = option("--publish");
const unmeasured = args.includes("--unmeasured");
const knownIds = [...CONTENT_SOURCES.map((source) => source.id), ...CONTENT_PACKS.map((pack) => pack.id), ...MODEL_PACKS.map((pack) => pack.id), GM_SOURCE.id];
const unknownIds = (selection ?? []).filter((id) => !knownIds.includes(id));

if (unknownIds.length > 0) {
  throw new Error(`--only takes a comma-separated list of ${knownIds.join(", ")} (unknown: ${unknownIds.join(", ")})`);
}

if (publishRoot !== null && (selection !== null || unmeasured)) {
  throw new Error("--publish builds the whole measured catalog: use it with --all and without --unmeasured");
}

function option(name)
{
  const index = args.indexOf(name);

  if (index === -1) {
    return null;
  }

  if (args[index + 1] === undefined || args[index + 1].startsWith("--")) {
    throw new Error(`${name} needs a value`);
  }

  return args[index + 1];
}

function packSelected(pack)
{
  return selection === null || selection.includes(pack.id) || selection.includes(pack.source);
}

function deliver(directory)
{
  if (installRoot !== null) {
    installPack(directory, installRoot);
  }

  return directory;
}

fs.mkdirSync(root, { recursive: true });

const built = [];
const builder = new PackBuilder({ root, unmeasured });
const oneShots = new OneShotPackBuilder({ root, unmeasured });
const gear = new GearPackBuilder({ root });

if (selection === null || selection.includes(GM_SOURCE.id) || selection.includes(GM_SOURCE.packId)) {
  built.push(deliver(buildGmPack(root, unmeasured)));
}

for (const source of CONTENT_SOURCES) {
  const packs = CONTENT_PACKS.filter((pack) => pack.source === source.id && packSelected(pack));

  if (packs.length === 0) {
    continue;
  }

  if (publishRoot !== null && source.publish === false) {
    console.log(`[content] ${source.id}: not published (its terms allow local builds only)`);
    continue;
  }

  const extract = extractSource(source, root);

  try {
    for (const pack of packs) {
      prepareNoteLibraries(pack, extract);
      const packBuilder = pack.gear === undefined ? (pack.kits === undefined && pack.library !== true ? builder : oneShots) : gear;

      built.push(deliver(packBuilder.build(pack, source, extract)));
    }
  } finally {
    fs.rmSync(extract, { recursive: true, force: true });
  }
}

const models = new ModelPackBuilder({ root });

for (const pack of MODEL_PACKS.filter((entry) => selection === null || selection.includes(entry.id))) {
  built.push(deliver(models.build(pack)));
}

if (publishRoot !== null) {
  publishContentIndex({
    packs: built,
    publishRoot: path.resolve(publishRoot),
    baseUrl: option("--base-url"),
    modelsBaseUrl: option("--models-base-url"),
    previous: option("--previous"),
    demos: option("--demos"),
  });
}

console.log(`[content] ready: ${installRoot ?? root}`);
