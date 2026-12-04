import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export function perceptionPack(contentRoot)
{
  if (contentRoot === null || !fs.existsSync(contentRoot)) {
    return null;
  }

  for (const entry of fs.readdirSync(contentRoot, { withFileTypes: true })) {
    const manifest = path.join(contentRoot, entry.name, "pack.json");

    if (!entry.isDirectory() || entry.name.startsWith(".") || !fs.existsSync(manifest)) {
      continue;
    }

    const models = JSON.parse(fs.readFileSync(manifest, "utf8")).models ?? [];

    if (models.some((model) => model.kind === "perception")) {
      return path.join(contentRoot, entry.name);
    }
  }

  return null;
}

export function scorePerception({ root, folder, contentRoot, wavs })
{
  const pack = perceptionPack(contentRoot);

  if (pack === null || wavs.length === 0) {
    return new Map();
  }

  const build = spawnSync("cargo", ["build", "--release", "-p", "nodaw-models", "--example", "perception_score"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });

  if (build.status !== 0) {
    throw new Error("cannot build the perception_score example");
  }

  const scorer = path.join(root, "target", "release", "examples", "perception_score");
  const result = spawnSync(scorer, [pack, ...wavs.map((wav) => path.join(folder, wav))], { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });

  if (result.status !== 0) {
    throw new Error(`perception scoring failed:\n${result.stderr}`);
  }

  const scores = new Map();

  for (const line of result.stdout.split("\n").filter((text) => text.trim() !== "")) {
    const row = JSON.parse(line);

    scores.set(path.basename(row.file), row.aesthetics);
  }

  return scores;
}
