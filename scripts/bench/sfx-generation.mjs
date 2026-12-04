#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { desktopContentRoot } from "../content/content-root.mjs";
import { perceptionPack } from "./perception-scores.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");
const args = process.argv.slice(2);
const label = option("--label");
const contentRoot = option("--content") ?? process.env["NODAW_CONTENT_DIR"] ?? desktopContentRoot();
const promptsFile = path.join(import.meta.dirname, "sfx-generation-prompts.txt");
const folder = path.join(root, "reference-runs", `sfx-generation-${label}`);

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

function generatorPack()
{
  const directory = path.join(contentRoot, "stable-audio-sfx");

  if (!fs.existsSync(path.join(directory, "pack.json"))) {
    throw new Error(`the Stable Audio pack is not installed in ${contentRoot}`);
  }

  return directory;
}

function wavMetrics(file)
{
  const bytes = fs.readFileSync(file);
  const channels = bytes.readUInt16LE(22);
  const rate = bytes.readUInt32LE(24);
  let offset = 12;

  while (bytes.toString("ascii", offset, offset + 4) !== "data") {
    offset += 8 + bytes.readUInt32LE(offset + 4);
  }

  const start = offset + 8;
  const frames = (bytes.length - start) / (2 * channels);
  const threshold = 10 ** (-50 / 20);
  let peak = 0;
  let sum = 0;
  let first = -1;
  let last = -1;

  for (let frame = 0; frame < frames; frame += 1) {
    let value = 0;

    for (let channel = 0; channel < channels; channel += 1) {
      value = Math.max(value, Math.abs(bytes.readInt16LE(start + (frame * channels + channel) * 2) / 32768));
    }

    peak = Math.max(peak, value);
    sum += value * value;

    if (value > threshold) {
      first = first === -1 ? frame : first;
      last = frame;
    }
  }

  const db = (value) => 20 * Math.log10(Math.max(value, 1e-9));

  return { peakDb: db(peak), rmsDb: db(Math.sqrt(sum / Math.max(frames, 1))), activeSeconds: first === -1 ? 0 : (last - first) / rate, leadMs: first === -1 ? 0 : (first / rate) * 1000 };
}

function main()
{
  if (label === null || !/^[A-Za-z0-9._-]+$/u.test(label)) {
    throw new Error("--label <name> is required (letters, digits, dot, dash, underscore)");
  }

  if (fs.existsSync(folder)) {
    throw new Error(`${path.relative(root, folder)} exists: runs are immutable, pick a new label`);
  }

  const entries = fs.readFileSync(promptsFile, "utf8").split("\n").filter((line) => /^[a-z]/u.test(line)).map((line) => {
    const [name, seconds, prompt, recipe] = line.split("|");

    return { name, seconds: Number(seconds), prompt, recipe: recipe === "-" ? null : recipe };
  });

  fs.mkdirSync(path.join(folder, "recipes"), { recursive: true });
  run("cargo", ["build", "--release", "-p", "nodaw-models", "--example", "sfx_generate", "--example", "perception_score"], { stdio: ["ignore", "inherit", "inherit"] });
  run("cargo", ["build", "--release", "-p", "nodaw-dsp", "--example", "sfx_previews"], { stdio: ["ignore", "inherit", "inherit"] });

  const generated = run(path.join(root, "target", "release", "examples", "sfx_generate"), [generatorPack(), folder, promptsFile, "--seeds", "1"]);
  const timing = new Map(
    generated.split("\n").filter((line) => line.includes("\t")).map((line) => {
      const [file, , elapsed] = line.split("\t");

      return [path.basename(file), Number(elapsed)];
    }),
  );

  run(path.join(root, "target", "release", "examples", "sfx_previews"), ["--out", path.join(folder, "recipes")]);

  const perception = perceptionPack(contentRoot);
  const ranks = new Map();

  if (perception !== null) {
    const describe = entries.flatMap((entry) => ["--describe", entry.prompt]);
    const scored = run(path.join(root, "target", "release", "examples", "perception_score"), [perception, ...entries.map((entry) => path.join(folder, `${entry.name}-1.wav`)), ...describe]);

    for (const line of scored.split("\n").filter((text) => text.trim() !== "")) {
      const row = JSON.parse(line);
      const name = path.basename(row.file).replace(/-1\.wav$/u, "");
      const own = entries.find((entry) => entry.name === name);
      const sorted = [...row.similarity].sort((left, right) => right.score - left.score);

      ranks.set(name, {
        rank: sorted.findIndex((item) => item.text === own?.prompt) + 1,
        score: row.similarity.find((item) => item.text === own?.prompt)?.score ?? null,
        quality: row.aesthetics.quality,
      });
    }
  }

  const rows = entries.map((entry) => ({
    ...entry,
    wav: `${entry.name}-1.wav`,
    elapsed: timing.get(`${entry.name}-1.wav`) ?? null,
    metrics: wavMetrics(path.join(folder, `${entry.name}-1.wav`)),
    clap: ranks.get(entry.name) ?? null,
  }));

  fs.writeFileSync(path.join(folder, "run.json"), `${JSON.stringify({ label, createdAt: new Date().toISOString(), contentRoot, rows }, null, 2)}\n`);
  fs.writeFileSync(path.join(folder, "report.md"), report(rows));
  fs.writeFileSync(path.join(folder, "index.html"), page(rows));
  process.stdout.write(`${report(rows)}\nRun written to ${path.relative(root, folder)}/ (open index.html to listen).\n`);
}

function fixed(value, digits = 1)
{
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "–";
}

function report(rows)
{
  const ranked = rows.filter((row) => row.clap !== null);
  const top1 = ranked.filter((row) => row.clap.rank === 1).length;
  const top3 = ranked.filter((row) => row.clap.rank <= 3).length;
  const seconds = rows.reduce((total, row) => total + row.seconds, 0);
  const elapsed = rows.reduce((total, row) => total + (row.elapsed ?? 0), 0);
  const lines = rows.map((row) =>
    `| ${row.name} | ${row.seconds} | ${fixed(row.elapsed, 2)} | ${fixed(row.metrics.peakDb)} | ${fixed(row.metrics.rmsDb)} | ${fixed(row.metrics.activeSeconds, 2)} | ${
      fixed(row.metrics.leadMs, 0)
    } | ${row.clap?.rank ?? "–"} | ${fixed(row.clap?.score, 2)} | ${fixed(row.clap?.quality)} | ${row.recipe ?? "–"} |`
  );

  return [
    `# SFX generation check \`${label}\``,
    "",
    `- ${rows.length} prompts, ${seconds} s of audio generated in ${fixed(elapsed)} s (${fixed(elapsed / seconds, 2)} s per second, model load included once)`,
    ranked.length === 0
      ? "- Perception pack not installed: no CLAP ranking"
      : `- CLAP ranks the clip's own prompt first for ${top1}/${ranked.length} clips and in the top 3 for ${top3}/${ranked.length} (chance: 1/${rows.length})`,
    "",
    "| Clip | Sec | Gen s | Peak dBFS | RMS dBFS | Active s | Lead ms | Own-prompt rank | CLAP | PQ | Recipe equivalent |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...lines,
    "",
  ].join("\n");
}

function page(rows)
{
  const items = rows.map((row) => {
    const recipe = row.recipe === null
      ? "<span class=muted>no built-in recipe</span>"
      : `<audio controls preload=none src="recipes/${row.recipe}_1.wav"></audio> <span class=muted>sfx/${row.recipe}</span>`;

    return `<tr><td><b>${row.name}</b><br><span class=muted>${row.prompt}</span></td><td><audio controls preload=none src="${row.wav}"></audio></td><td>${recipe}</td><td>${
      row.clap === null ? "–" : `#${row.clap.rank}`
    }</td></tr>`;
  });

  return `<!doctype html><meta charset=utf-8><title>SFX generation ${label}</title><style>body{font:14px system-ui;margin:24px}td{padding:6px 10px;vertical-align:top;border-bottom:1px solid #ddd}.muted{color:#777;font-size:12px}</style><h1>SFX generation ${label}</h1><p class=muted>Generated with Stable Audio 3 Small SFX — Powered by Stability AI. Recipe column: the built-in NoDAW recipe for the same sound where one exists.</p><table><tr><th>Prompt</th><th>Generated</th><th>Recipe</th><th>CLAP rank</th></tr>${
    items.join("")
  }</table>\n`;
}

try {
  main();
} catch (error) {
  if (label !== null && fs.existsSync(folder) && !(error instanceof Error && error.message.includes("runs are immutable"))) {
    fs.rmSync(folder, { recursive: true, force: true });
  }

  throw error;
}
