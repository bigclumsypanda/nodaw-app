#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { desktopContentRoot } from "../content/content-root.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");
const args = process.argv.slice(2);
const label = option("--label");
const contentRoot = option("--content") ?? process.env["NODAW_CONTENT_DIR"] ?? desktopContentRoot();
const only = option("--only")?.split(",").map((name) => name.trim()).filter((name) => name.length > 0) ?? null;
const songs = path.join(root, "tests", "Support", "ReferenceSongs");
const cache = path.join(root, "target", "take-analysis-cache");
const PIPELINE_VERSION = pipelineVersion();
const SKIPPED = new Set(["sfx-set"]);

function option(name)
{
  const index = args.indexOf(name);

  return index === -1 ? null : (args[index + 1] ?? null);
}

function run(command, commandArgs, options = {})
{
  const result = spawnSync(command, commandArgs, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });

  if (result.status !== 0) {
    throw new Error(`${command} ${commandArgs.join(" ")} failed:\n${result.stderr ?? ""}`);
  }

  return result.stdout ?? "";
}

function pipelineVersion()
{
  const source = fs.readFileSync(path.join(root, "crates", "models", "src", "music", "analysis.rs"), "utf8");
  const match = /PIPELINE_VERSION:\s*u32\s*=\s*(\d+)/.exec(source);

  if (match === null) {
    throw new Error("PIPELINE_VERSION not found in crates/models/src/music/analysis.rs");
  }

  return Number(match[1]);
}

function cached(file)
{
  try {
    const analysis = JSON.parse(fs.readFileSync(file, "utf8"));

    return analysis.version === PIPELINE_VERSION ? analysis : null;
  } catch {
    return null;
  }
}

function renders()
{
  const given = option("--renders");

  if (given === null) {
    throw new Error("--renders <folder or label> is required: a `pnpm bench:sound` run holding <song>.wav");
  }

  const folder = fs.existsSync(given) ? path.resolve(given) : path.join(root, "reference-runs", given);

  if (!fs.existsSync(folder)) {
    throw new Error(`no render folder ${given}`);
  }

  return folder;
}

function names(folder)
{
  return fs.readdirSync(songs)
    .filter((file) => file.endsWith(".nds"))
    .map((file) => file.slice(0, -".nds".length))
    .filter((name) => !SKIPPED.has(name) && (only === null || only.includes(name)) && fs.existsSync(path.join(folder, `${name}.wav`)))
    .sort();
}

function analyse(folder, analyses)
{
  if (!fs.existsSync(path.join(contentRoot, "music-analysis", "pack.json"))) {
    throw new Error(`the music-analysis pack is not installed in ${contentRoot}`);
  }

  let built = false;

  fs.mkdirSync(cache, { recursive: true });

  for (const name of names(folder)) {
    const render = path.join(folder, `${name}.wav`);
    const sha256 = crypto.createHash("sha256").update(fs.readFileSync(render)).digest("hex");
    const kept = path.join(cache, `${sha256}.json`);

    if (cached(kept) !== null) {
      fs.copyFileSync(kept, path.join(analyses, `${name}.json`));
      console.log(`${name}: cached analysis`);
      continue;
    }

    if (!built) {
      run("cargo", ["build", "--release", "-p", "nodaw-models", "--example", "analyze_song"], { stdio: ["ignore", "inherit", "inherit"] });
      built = true;
    }

    const started = Date.now();

    run(path.join(root, "target", "release", "examples", "analyze_song"), [contentRoot, render, "--json", kept]);
    fs.copyFileSync(kept, path.join(analyses, `${name}.json`));
    console.log(`analysed ${name} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
}

function main()
{
  if (label === null) {
    throw new Error("usage: take-analysis.mjs --label <name> (--renders <run> | --analyses <folder>) [--only <song,…>] [--content <dir>]");
  }

  const folder = path.join(root, "reference-runs", `takes-${label}`);

  if (fs.existsSync(folder)) {
    throw new Error(`${folder} exists; runs are immutable, pick another label`);
  }

  const analyses = path.join(folder, "analyses");
  const saved = option("--analyses");

  fs.mkdirSync(analyses, { recursive: true });

  if (saved === null) {
    analyse(renders(), analyses);
  } else {
    for (const file of fs.readdirSync(saved).filter((entry) => entry.endsWith(".json") && (only === null || only.includes(entry.slice(0, -".json".length))))) {
      fs.copyFileSync(path.join(saved, file), path.join(analyses, file));
    }
  }

  const env = { ...process.env, NODAW_TAKES_OUT: folder, NODAW_TAKES_LABEL: label };
  const result = spawnSync("pnpm", ["exec", "vitest", "run", "tests/Support/TakeAnalysisBench.test.ts"], { cwd: root, env, stdio: "inherit" });

  if (result.status !== 0) {
    throw new Error("scoring the sketches failed (see the vitest output above)");
  }

  console.log(fs.readFileSync(path.join(folder, "report.md"), "utf8"));
  console.log(`run written to ${path.relative(root, folder)}`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
