import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { hashFile } from "./pack-files.mjs";

const WINDOWS = process.platform === "win32";

// System32 bsdtar on Windows: a GNU tar first on PATH (Git Bash) takes `C:` for a remote host.
const TAR = WINDOWS ? path.join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "tar.exe") : "tar";

export function unpackArchive(file, target)
{
  if (file.endsWith(".zip")) {
    unzip(file, target);
  } else {
    execFileSync(TAR, ["-xzf", file, "-C", target], { stdio: "inherit" });
  }
}

function unzip(file, target)
{
  if (WINDOWS) {
    execFileSync(TAR, ["-xf", file, "-C", target], { stdio: "inherit" });
  } else {
    execFileSync("unzip", ["-q", file, "-d", target], { stdio: "inherit" });
  }
}

export function downloadPinned(url, target, sha256)
{
  if (fs.existsSync(target) && hashFile(target) === sha256) {
    return;
  }

  console.log(`[content] downloading ${url}`);
  execFileSync("curl", ["-fL", "--retry", "3", "--connect-timeout", "30", "-o", `${target}.part`, url], { stdio: "inherit" });

  if (hashFile(`${target}.part`) !== sha256) {
    fs.rmSync(`${target}.part`, { force: true });
    throw new Error(`SHA-256 mismatch: ${url}`);
  }

  fs.renameSync(`${target}.part`, target);
}

export function extractSource(source, root)
{
  const cache = path.join(root, ".cache");
  const extract = path.join(cache, `${source.id}-extract`);

  fs.mkdirSync(cache, { recursive: true });
  fs.rmSync(extract, { recursive: true, force: true });
  fs.mkdirSync(extract, { recursive: true });

  if (source.files !== undefined) {
    extractFiles(source, cache, extract);
    checkLicense(source, extract, source.license.file);

    return extract;
  }

  if (source.archives !== undefined) {
    for (const archive of source.archives) {
      const target = path.join(extract, archive.dir);
      const rar = archive.format === "rar";
      const file = path.join(cache, `${source.id}-${archive.sha256.slice(0, 16)}.${rar ? "rar" : "zip"}`);

      fs.mkdirSync(target, { recursive: true });
      downloadPinned(archive.url, file, archive.sha256);

      // Only the pinned, hash-verified file reaches the extractor.
      if (rar) {
        extractRar(file, target);
      } else {
        unzip(file, target);
      }

      if (!WINDOWS) {
        execFileSync("chmod", ["-R", "u+w", target], { stdio: "inherit" });
      }
      writeTerms(source, target);
      checkLicense(source, extract, path.join(archive.dir, source.license.file));
    }

    checkEvidence(source, extract);

    return extract;
  }

  if (source.release === undefined) {
    const archive = path.join(cache, `${source.id}-${source.commit}.tar.gz`);

    downloadPinned(`https://codeload.github.com/${source.repo}/tar.gz/${source.commit}`, archive, source.sha256);
    execFileSync(TAR, ["-xzf", archive, "--strip-components=1", "-C", extract], { stdio: "inherit" });
  } else {
    const archive = path.join(cache, `${source.id}-${source.sha256.slice(0, 16)}.zip`);

    downloadPinned(source.release, archive, source.sha256);
    unzip(archive, extract);
  }

  checkLicense(source, extract, source.license.file);

  return extract;
}

export function licenseFile(source)
{
  return source.archives === undefined ? source.license.file : path.join(source.archives[0].dir, source.license.file);
}

function extractFiles(source, cache, extract)
{
  const folder = path.join(cache, `${source.id}-files`);

  fs.mkdirSync(folder, { recursive: true });

  for (const [name, sha256] of Object.entries(source.files.sha256)) {
    const cached = path.join(folder, `${sha256.slice(0, 16)}-${path.basename(name)}`);
    const target = path.join(extract, name);

    downloadPinned(`${source.files.base}${name.split("/").map(encodeURIComponent).join("/")}`, cached, sha256);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(cached, target);
  }
}

function writeTerms(source, target)
{
  if (source.license.terms !== undefined) {
    fs.writeFileSync(path.join(target, source.license.file), `${source.license.terms.join("\n")}\n`);
  }
}

function checkLicense(source, extract, file)
{
  const license = fs.readFileSync(path.join(extract, file), "utf8");

  if (!license.includes(source.license.marker)) {
    throw new Error(`Expected the upstream ${source.license.id} license in ${source.id}/${file}`);
  }
}

function extractRar(file, target)
{
  const tools = [
    ["unrar", ["x", "-o+", "-idq", file, `${target}${path.sep}`]],
    ["7zz", ["x", "-y", `-o${target}`, file]],
    [WINDOWS ? TAR : "bsdtar", ["-xf", file, "-C", target]],
    ["unar", ["-q", "-f", "-o", target, file]],
    ["7z", ["x", "-y", `-o${target}`, file]],
  ];

  for (const [tool, args] of tools) {
    try {
      execFileSync(tool, args, { stdio: ["ignore", "ignore", "inherit"] });

      return;
    } catch {
    }
  }

  throw new Error(`Extracting ${path.basename(file)} needs a RAR extractor: install unrar, 7-Zip (7zz), bsdtar or unar`);
}

function checkEvidence(source, extract)
{
  const evidence = source.license.evidence;

  if (evidence === undefined) {
    return;
  }

  const file = path.join(extract, evidence.file);

  if (!fs.existsSync(file) || hashFile(file) !== evidence.sha256) {
    throw new Error(`The license document ${evidence.file} of ${source.id} is missing or changed`);
  }
}
