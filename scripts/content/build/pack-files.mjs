import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function hashFile(file)
{
  const hash = crypto.createHash("sha256");
  const descriptor = fs.openSync(file, "r");
  const buffer = Buffer.alloc(1024 * 1024);

  try {
    for (let count = fs.readSync(descriptor, buffer, 0, buffer.length, null); count > 0; count = fs.readSync(descriptor, buffer, 0, buffer.length, null)) {
      hash.update(buffer.subarray(0, count));
    }
  } finally {
    fs.closeSync(descriptor);
  }

  return hash.digest("hex");
}

export function containedFile(directory, reference)
{
  const resolved = path.resolve(directory, reference.replaceAll("\\", "/"));
  const relative = path.relative(directory, resolved);

  if (relative.startsWith("..") || path.isAbsolute(relative) || !fs.lstatSync(resolved, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Unsafe or missing source file: ${reference}`);
  }

  return resolved;
}

export function packFileEntries(directory)
{
  const walk = (prefix) =>
    fs.readdirSync(path.join(directory, prefix), { withFileTypes: true }).flatMap((entry) => {
      const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;

      return entry.isDirectory() ? walk(relative) : [relative];
    });

  return walk("").filter((relative) => relative !== "pack.json").sort().map((relative) => ({
    path: relative,
    sha256: hashFile(path.join(directory, relative)),
    bytes: fs.statSync(path.join(directory, relative)).size,
  }));
}

export function withRevision(manifest)
{
  const { files, instruments, models, gear, ...identity } = manifest;
  const revision = crypto.createHash("sha256").update(JSON.stringify(manifest)).digest("hex");

  return {
    ...identity,
    revision,
    files,
    ...(instruments === undefined ? {} : { instruments }),
    ...(models === undefined ? {} : { models }),
    ...(gear === undefined ? {} : { gear }),
  };
}

export function replacePack(staging, target)
{
  const backup = path.join(path.dirname(target), `.previous-${path.basename(target)}`);

  if (fs.existsSync(backup) && !fs.existsSync(target)) {
    fs.renameSync(backup, target);
  }

  fs.rmSync(backup, { recursive: true, force: true });

  if (fs.existsSync(target)) {
    fs.renameSync(target, backup);
  }

  try {
    fs.renameSync(staging, target);
  } catch (error) {
    if (fs.existsSync(backup)) {
      fs.renameSync(backup, target);
    }

    throw error;
  }

  fs.rmSync(backup, { recursive: true, force: true });
}

export function installPack(directory, installRoot)
{
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, "pack.json"), "utf8"));

  if (path.resolve(directory) === path.join(installRoot, manifest.id)) {
    return;
  }

  fs.mkdirSync(installRoot, { recursive: true });

  for (const file of manifest.files) {
    const resolved = containedFile(directory, file.path);

    if (fs.statSync(resolved).size !== file.bytes || hashFile(resolved) !== file.sha256) {
      throw new Error(`Prepared pack verification failed: ${manifest.id}/${file.path}`);
    }
  }

  const staging = path.join(installRoot, `.building-${manifest.id}`);

  fs.rmSync(staging, { recursive: true, force: true });
  fs.cpSync(directory, staging, { recursive: true });
  replacePack(staging, path.join(installRoot, manifest.id));
  console.log(`[content] installed ${manifest.id}`);
}

export function fitBytes(text, max)
{
  let out = "";

  for (const character of text) {
    if (Buffer.byteLength(out + character, "utf8") > max) {
      break;
    }

    out += character;
  }

  return out;
}
