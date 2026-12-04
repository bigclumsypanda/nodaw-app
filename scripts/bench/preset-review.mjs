import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { perceptionPack } from "./perception-scores.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function options(argv)
{
  const found = { label: null, content: null, rankOnly: false };

  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--rank-only") {
      found.rankOnly = true;
      continue;
    }

    if (argv[index] === "--label" || argv[index] === "--content") {
      found[argv[index].slice(2)] = argv[index + 1] ?? null;
      index += 1;
    }
  }

  if (found.label === null || !/^[a-z0-9][a-z0-9._-]{0,47}$/iu.test(found.label)) {
    throw new Error("usage: node scripts/bench/preset-review.mjs --label <name> [--content <dir>]");
  }

  return found;
}

function run(command, args, extra = {})
{
  const result = spawnSync(command, args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...extra });

  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed:\n${result.stderr ?? ""}`);
  }

  return result.stdout ?? "";
}

function stats(values)
{
  const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);
  const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(values.length, 1)) || 1;

  return { mean, deviation };
}

function main()
{
  const { label, content, rankOnly } = options(process.argv.slice(2));
  const benchLabel = `preset-review-${label}`;
  const folder = path.join(root, "reference-runs", benchLabel);
  const scratch = path.join(root, "reference-runs", "preset-review-sources", label);

  if (!rankOnly) {
    if (fs.existsSync(folder)) {
      throw new Error(`reference-runs/${benchLabel} exists; runs are immutable (--rank-only ranks it again)`);
    }

    fs.rmSync(scratch, { recursive: true, force: true });

    run("pnpm", ["exec", "vitest", "run", "tests/Support/PresetReview.test.ts"], { env: { ...process.env, NODAW_PRESET_REVIEW_OUT: scratch }, stdio: "inherit" });

    run("node", ["scripts/render-reference-songs.mjs", "--label", benchLabel, "--sources", path.join(scratch, "sources"), ...(content === null ? [] : ["--content", content])], { stdio: "inherit" });
  }

  const presets = JSON.parse(fs.readFileSync(path.join(scratch, "presets.json"), "utf8"));

  const benchRun = JSON.parse(fs.readFileSync(path.join(folder, "run.json"), "utf8"));
  const pack = perceptionPack(benchRun.contentRoot);

  if (pack === null) {
    throw new Error("the perception model pack is not installed: the review needs it (pnpm content:fetch --only perception-models --install)");
  }

  const songs = new Map(benchRun.songs.map((song) => [song.name, song]));
  const ordered = presets.filter((preset) => songs.has(preset.song));
  const scorer = path.join(root, "target", "release", "examples", "perception_score");
  const wavs = ordered.map((preset) => path.join(folder, songs.get(preset.song).wav));
  const lines = wavs.map(() => ({ aesthetics: null, similarity: [] }));

  for (let start = 0; start < ordered.length; start += 32) {
    const describe = ordered.slice(start, start + 32).flatMap((preset) => ["--describe", preset.description]);
    const rows = run(scorer, [pack, ...wavs, ...describe]).split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line));

    rows.forEach((row, index) => {
      lines[index].aesthetics = row.aesthetics;
      lines[index].similarity.push(...row.similarity.map((entry) => entry.score));
    });
  }

  const rows = ordered.map((preset, index) => {
    const similarity = lines[index]?.similarity ?? [];
    const own = similarity[index] ?? 0;
    const rank = 1 + similarity.filter((value) => value > own).length;
    const scores = songs.get(preset.song).perception ?? lines[index]?.aesthetics ?? {};

    return {
      ...preset,
      quality: scores.quality ?? 0,
      enjoyment: scores.enjoyment ?? 0,
      usefulness: scores.usefulness ?? 0,
      complexity: scores.complexity ?? 0,
      fit: own,
      fitRank: rank,
      lufs: songs.get(preset.song).metrics?.integratedLufs ?? null,
    };
  });

  const z = Object.fromEntries(["quality", "enjoyment", "usefulness", "fit"].map((key) => [key, stats(rows.map((row) => row[key]))]));

  for (const row of rows) {
    const standard = (key) => (row[key] - z[key].mean) / z[key].deviation;

    row.score = Number(((standard("quality") + standard("enjoyment") + standard("usefulness")) / 3 + 0.5 * standard("fit")).toFixed(3));
  }

  const roles = [...new Set(rows.map((row) => row.role))].sort();
  const ranking = Object.fromEntries(roles.map((role) => [role, rows.filter((row) => row.role === role).sort((left, right) => right.score - left.score)]));

  fs.writeFileSync(path.join(folder, "ranking.json"), `${JSON.stringify({ label, createdAt: new Date().toISOString(), ranking }, null, 2)}\n`);

  const markdown = [
    `# Preset review ${label}`,
    "",
    "Score = mean of standardized PQ, CE and CU + 0.5 × standardized description fit (CLAP similarity of the render to its own description; rank 1 = its own description fits best among all).",
    "",
  ];

  for (const role of roles) {
    markdown.push(`## ${role}`, "", "| # | Preset | Score | PQ | CE | CU | Fit (rank) |", "|---|---|---|---|---|---|---|");
    ranking[role].forEach((row, index) =>
      markdown.push(`| ${index + 1} | ${row.id} | ${row.score} | ${row.quality.toFixed(2)} | ${row.enjoyment.toFixed(2)} | ${row.usefulness.toFixed(2)} | ${row.fit.toFixed(3)} (${row.fitRank}) |`)
    );
    markdown.push("");
  }

  fs.writeFileSync(path.join(folder, "ranking.md"), `${markdown.join("\n")}\n`);
  process.stdout.write(`Ranking written to reference-runs/${benchLabel}/ranking.md\n`);
}

main();
