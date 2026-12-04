import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { CONTENT_PACKS } from "../catalog/index.mjs";
import { MODEL_PACKS } from "../catalog/models.mjs";
import { GM_SOURCE } from "../gm-catalog.mjs";
import { hashFile } from "./pack-files.mjs";

const PART_BYTES = 1024 * 1024 * 1024;
const STORED_EXTENSIONS = ".wav:.flac:.ogg:.mp3:.aif:.aiff:.sf2:.gguf";
const BUNDLED_INDEX = path.join(import.meta.dirname, "..", "..", "..", "src-tauri", "resources", "content-index.json");

export function publishContentIndex(options)
{
  const baseUrl = taggedUrl(options.baseUrl, "--base-url");
  const modelsBaseUrl = taggedUrl(options.modelsBaseUrl, "--models-base-url");
  const previous = JSON.parse(fs.readFileSync(options.previous ?? BUNDLED_INDEX, "utf8"));
  const context = {
    ...options,
    baseUrl,
    modelsBaseUrl,
    previous,
    release: path.join(options.publishRoot, "release"),
    models: path.join(options.publishRoot, "models"),
    published: publishedModelFiles(previous),
  };

  fs.mkdirSync(context.release, { recursive: true });
  fs.mkdirSync(context.models, { recursive: true });

  const packs = options.packs.map((directory) => publishPack(directory, context));
  const index = { format: { id: "nodaw/content-index", version: 1 }, packs };

  fs.writeFileSync(path.join(options.publishRoot, "content-index.json"), `${JSON.stringify(index, null, 2)}\n`);
  console.log(`[content] published ${packs.length} packs to ${options.publishRoot}`);
  console.log(`[content] upload new archives: gh release upload <version tag> ${path.join(context.release, "*")}`);
  console.log(`[content] upload new model files: gh release upload <models tag> ${path.join(context.models, "*")}`);
}

function taggedUrl(url, flag)
{
  if (url === null || !url.startsWith("https://")) {
    throw new Error(`--publish needs ${flag} https://… (where those files will be uploaded)`);
  }

  if (url.includes("/releases/latest/")) {
    throw new Error(`${flag} must name a tagged release (…/releases/download/<tag>), not releases/latest`);
  }

  return url.replace(/\/$/u, "");
}

function publishedModelFiles(previous)
{
  const urls = new Map();

  for (const pack of previous.packs) {
    for (const sources of Object.values(pack.sources ?? {})) {
      for (const url of sources) {
        urls.set(url.slice(url.lastIndexOf("/") + 1), url);
      }
    }
  }

  return urls;
}

function publishPack(directory, context)
{
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, "pack.json"), "utf8"));
  const offer = catalogueOffer(manifest.id);
  const shareAlike = manifest.license.id.startsWith("CC-BY-SA");

  if (shareAlike !== (offer.tier === "share-alike")) {
    throw new Error(`${manifest.id}: license ${manifest.license.id} needs tier ${shareAlike ? "share-alike" : "core, recommended or optional"}, not ${offer.tier}`);
  }

  const entry = {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    revision: manifest.revision,
    tier: offer.tier,
    summary: offer.summary,
    license: manifest.license,
    installedBytes: manifest.files.reduce((total, file) => total + file.bytes, 0),
    instruments: (manifest.instruments ?? []).map((instrument) => ({ id: instrument.id, name: instrument.name, roles: instrument.roles, tags: instrument.tags, description: instrument.description })),
    models: (manifest.models ?? []).map((model) => ({ id: model.id, name: model.name, kind: model.kind, description: model.description, runtime: model.runtime })),
    ...(offer.acceptance === undefined ? {} : { acceptance: offer.acceptance }),
  };

  if ((manifest.models ?? []).length > 0) {
    return { ...entry, manifest, sources: modelSources(directory, manifest, context) };
  }

  const earlier = context.previous.packs.find((pack) => pack.id === manifest.id && pack.revision === manifest.revision && (pack.parts ?? []).length > 0);

  if (earlier !== undefined) {
    return { ...entry, parts: earlier.parts, ...(earlier.demo === undefined ? {} : { demo: earlier.demo }) };
  }

  const base = `${manifest.id}-${manifest.version}-${manifest.revision.slice(0, 12)}`;
  const demo = context.demos === null ? null : publishDemo(manifest.id, base, context);

  return { ...entry, parts: publishArchive(directory, base, context), ...(demo === null ? {} : { demo }) };
}

function modelSources(directory, manifest, context)
{
  const recipe = MODEL_PACKS.find((pack) => pack.id === manifest.id);

  return Object.fromEntries(manifest.files.map((file) => {
    const upstream = recipe?.files.find((entry) => entry.path === file.path)?.url;

    if (upstream !== undefined) {
      return [file.path, [upstream]];
    }

    const name = `${file.sha256.slice(0, 16)}-${path.basename(file.path)}`;
    const published = context.published.get(name);

    if (published !== undefined) {
      return [file.path, [published]];
    }

    fs.copyFileSync(path.join(directory, file.path), path.join(context.models, name));

    return [file.path, [`${context.modelsBaseUrl}/${name}`]];
  }));
}

function publishArchive(directory, base, context)
{
  const archive = path.join(context.release, `${base}.zip`);

  fs.rmSync(archive, { force: true });
  execFileSync("zip", ["-q", "-r", "-X", "-n", STORED_EXTENSIONS, archive, "."], { cwd: directory, stdio: "inherit" });

  return splitArchive(archive, base, context.release).map((file) => ({
    url: `${context.baseUrl}/${path.basename(file)}`,
    bytes: fs.statSync(file).size,
    sha256: hashFile(file),
  }));
}

function catalogueOffer(id)
{
  if (id === GM_SOURCE.packId) {
    return { tier: GM_SOURCE.tier, summary: GM_SOURCE.summary };
  }

  const pack = [...CONTENT_PACKS, ...MODEL_PACKS].find((entry) => entry.id === id);

  if (pack === undefined) {
    throw new Error(`Pack ${id} is not in the catalogue`);
  }

  return { tier: pack.tier, summary: pack.summary, acceptance: pack.acceptance };
}

function splitArchive(archive, base, folder)
{
  const size = fs.statSync(archive).size;

  if (size <= PART_BYTES) {
    return [archive];
  }

  const parts = [];
  const descriptor = fs.openSync(archive, "r");
  const buffer = Buffer.alloc(8 * 1024 * 1024);

  try {
    for (let offset = 0, index = 1; offset < size; offset += PART_BYTES, index += 1) {
      const part = path.join(folder, `${base}.zip.${String(index).padStart(3, "0")}`);
      const output = fs.openSync(part, "w");

      try {
        for (let done = 0; done < Math.min(PART_BYTES, size - offset);) {
          const count = fs.readSync(descriptor, buffer, 0, Math.min(buffer.length, PART_BYTES - done), offset + done);

          fs.writeSync(output, buffer, 0, count);
          done += count;
        }
      } finally {
        fs.closeSync(output);
      }

      parts.push(part);
    }
  } finally {
    fs.closeSync(descriptor);
  }

  fs.rmSync(archive);

  return parts;
}

function publishDemo(id, base, context)
{
  const source = path.join(context.demos, `${id}.wav`);

  if (!fs.existsSync(source)) {
    console.warn(`[content] no demo for ${id}`);

    return null;
  }

  const file = path.join(context.release, `${base}-demo.wav`);

  fs.copyFileSync(source, file);

  return { url: `${context.baseUrl}/${path.basename(file)}`, bytes: fs.statSync(file).size, sha256: hashFile(file) };
}
