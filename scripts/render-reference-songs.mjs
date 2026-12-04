#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { scorePerception } from "./bench/perception-scores.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runsFolder = path.join(root, "reference-runs");
const compareFolder = path.join(runsFolder, "compare");
const harness = "tests/Support/ReferenceSongs.test.ts";
const renderer = path.join(root, "target", "release", "examples", "reference_render");
const stemMeasurer = path.join(root, "target", "release", "examples", "stem_measure");
const labelPattern = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const SAME_RENDER_RESIDUAL_DB = -90;
const RENDER_MEMORY_BYTES = 512 * 1024 * 1024;
const MEASURE_ROUNDS = 4;

function usage()
{
  return [
    "Usage:",
    "  pnpm bench:sound --label <name> [--only <song,...>] [--sources <dir>] [--content <dir>] [--static-mix]",
    "  pnpm bench:sound --compare <labelA> <labelB>",
    "",
    "  --label <name>     Render into reference-runs/<name>/ (refused when the run exists).",
    "  --only <songs>     Comma-separated song names (file stems of the .nds scores).",
    "  --sources <dir>    Score folder (default tests/Support/ReferenceSongs); agent eval scores",
    "                     written with NODAW_EVAL_SCORES_DIR render the same way.",
    "  --jobs <n>         Songs rendered in parallel, one process each (default: all cores that free memory allows; RT × is",
    "                     measured under that load, use --jobs 1 for render-speed numbers).",
    "  --content <dir>    Installed content root (default: NODAW_CONTENT_DIR, else the app's <app data>/content).",
    '  --master <params>  Master params added to every song, e.g. "clip=off glue=tape" (A/B of master settings).',
    "  --static-mix       Render with the static role and master chains (`master automix=off tone=off mono=off",
    "                     clip=off`), the baseline of the automatic mix and master.",
    "  --compare <A> <B>  Delta table, report and A/B listening page in reference-runs/compare/<A>--<B>/.",
    "  -h, --help         Show this help.",
  ].join("\n");
}

function defaultJobs()
{
  return Math.max(1, Math.min(os.availableParallelism(), Math.floor(os.freemem() / RENDER_MEMORY_BYTES)));
}

function parseArguments(argv)
{
  const options = { label: null, only: null, sources: null, content: null, compare: null, jobs: String(defaultJobs()), staticMix: false, master: null, help: false };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === "--help" || argument === "-h") {
      options.help = true;
      continue;
    }

    if (argument === "--static-mix") {
      options.staticMix = true;
      continue;
    }

    if (argument === "--compare") {
      const labels = [argv[index + 1], argv[index + 2]];

      if (labels.some((label) => label === undefined || label.startsWith("--"))) {
        throw new Error("--compare needs two run labels");
      }

      options.compare = labels;
      index += 2;
      continue;
    }

    if (["--label", "--only", "--sources", "--content", "--jobs", "--master"].includes(argument)) {
      const value = argv[index + 1];

      if (value === undefined || value.startsWith("--")) {
        throw new Error(`${argument} needs a value`);
      }

      options[argument.slice(2)] = value;
      index += 1;
      continue;
    }

    throw new Error(`unknown argument: ${argument}`);
  }

  return options;
}

function validLabel(label)
{
  if (!labelPattern.test(label) || label === "compare") {
    throw new Error(`invalid run label "${label}": letters, digits, dot, dash and underscore only`);
  }

  return label;
}

function run(command, args, options = {})
{
  const result = spawnSync(command, args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });

  if (result.error !== undefined) {
    throw new Error(`cannot start ${command}: ${result.error.message}`);
  }

  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed${result.stderr ? `:\n${result.stderr.trim()}` : ""}`);
  }

  return result.stdout ?? "";
}

function gitState()
{
  const commit = run("git", ["rev-parse", "HEAD"]).trim();
  const dirty = run("git", ["status", "--porcelain"]).trim() !== "";

  return { commit, dirty };
}

function sha256(file)
{
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

async function renderRun(options)
{
  const label = validLabel(options.label);
  const folder = path.join(runsFolder, label);

  if (fs.existsSync(folder)) {
    throw new Error(`run "${label}" already exists in ${path.relative(root, folder)}: baselines are immutable, pick a new label`);
  }

  const sources = options.sources === null ? null : path.resolve(options.sources);

  fs.mkdirSync(folder, { recursive: true });

  try {
    const jobs = jobCount(options.jobs);

    compileSongs({ folder, content: options.content, sources, only: options.only, stems: null, staticMix: options.staticMix, master: options.master });
    run("cargo", ["build", "--release", "-p", "nodaw-dsp", "--example", "reference_render", "--example", "stem_measure"], { stdio: ["ignore", "inherit", "inherit"] });

    const firstPass = readJson(path.join(folder, "compile.json"));
    const content = fs.existsSync(firstPass.contentRoot) ? firstPass.contentRoot : null;

    for (let round = 0; round < MEASURE_ROUNDS; round += 1) {
      const stems = await measureStems({ folder, content, jobs });

      if (stems === null) {
        break;
      }

      compileSongs({ folder, content: options.content, sources, only: options.only, stems, staticMix: options.staticMix, master: options.master });
    }

    const compiled = readJson(path.join(folder, "compile.json"));
    const rendered = await inParallel(compiled.songs, jobs, (song) => renderSong(folder, song, content));
    const perception = scorePerception({ root, folder, contentRoot: content, wavs: rendered.map((song) => song.wav) });
    const songs = rendered.map((song) => ({ ...song, perception: perception.get(song.wav) ?? null }));
    const manifest = {
      label,
      jobs,
      createdAt: new Date().toISOString(),
      git: gitState(),
      contentRoot: content,
      sources: compiled.sources,
      engineVersion: compiled.engineVersion,
      packs: compiled.packs,
      prompt: compiled.prompt,
      songs,
    };

    fs.writeFileSync(path.join(folder, "run.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    fs.writeFileSync(path.join(folder, "report.md"), runReport(manifest));
    fs.writeFileSync(
      path.join(folder, "index.html"),
      listeningPage({ title: `Reference run ${label}`, songs: songs.map((song) => ({ name: song.name, a: song.wav, b: null, note: summaryLine(song.metrics) })) }),
    );
    process.stdout.write(`${runReport(manifest)}\nRun written to ${path.relative(root, folder)}/ (open index.html to listen).\n`);
  } catch (error) {
    fs.rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}

function compileSongs({ folder, content, sources, only, stems, staticMix, master })
{
  const env = { ...process.env, NODAW_BENCH_OUT: folder };

  if (master !== null) {
    env.NODAW_BENCH_MASTER = master;
  }

  if (staticMix) {
    env.NODAW_BENCH_STATIC_MIX = "1";
  }

  if (stems !== null) {
    env.NODAW_BENCH_STEMS = stems;
  }

  if (content !== null) {
    env.NODAW_CONTENT_DIR = path.resolve(content);
  }

  if (sources !== null) {
    env.NODAW_BENCH_SOURCES = sources;
  }

  if (only !== null) {
    env.NODAW_BENCH_ONLY = only;
  }

  const result = spawnSync("pnpm", ["exec", "vitest", "run", harness, "-t", "compiles the selected songs"], { cwd: root, env, stdio: "inherit" });

  if (result.status !== 0 || !fs.existsSync(path.join(folder, "compile.json"))) {
    throw new Error("compiling the scores failed (see the vitest output above for the song, line or pack)");
  }
}

function jobCount(value)
{
  const jobs = Number.parseInt(value, 10);

  if (!Number.isInteger(jobs) || jobs < 1 || String(jobs) !== value) {
    throw new Error("--jobs needs a positive integer");
  }

  return jobs;
}

async function inParallel(items, jobs, task)
{
  const results = new Array(items.length);
  let next = 0;
  let failure = null;

  const worker = async () => {
    while (failure === null && next < items.length) {
      const index = next;

      next += 1;

      try {
        results[index] = await task(items[index]);
      } catch (error) {
        failure ??= error;
      }
    }
  };

  await Promise.allSettled(Array.from({ length: Math.min(jobs, items.length) }, worker));

  if (failure !== null) {
    throw failure;
  }

  return results;
}

async function measureStems({ folder, content, jobs })
{
  const requests = path.join(folder, "stems");
  const files = fs.existsSync(requests) ? fs.readdirSync(requests).filter((file) => file.endsWith(".json")).sort() : [];

  if (files.length === 0) {
    return null;
  }

  const file = path.join(folder, "stems.json");
  const measured = fs.existsSync(file) ? readJson(file) : {};
  const outputs = await inParallel(files, jobs, (file) => {
    process.stdout.write(`[bench] measuring the stems of ${path.basename(file, ".json")}\n`);

    return captured(stemMeasurer, [path.join(requests, file), ...(content === null ? [] : ["--content", content])]);
  });

  for (const output of outputs) {
    for (const result of JSON.parse(output)) {
      measured[result.key] = { metrics: result.metrics, error: result.error };
    }
  }

  fs.writeFileSync(file, `${JSON.stringify(measured)}\n`);
  fs.rmSync(requests, { recursive: true, force: true });

  return file;
}

function captured(command, args)
{
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => reject(new Error(`cannot start ${command}: ${error.message}`)));
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`${path.basename(command)} ${args.join(" ")} failed:\n${stderr.trim()}`));

        return;
      }

      resolve(stdout);
    });
  });
}

async function renderSong(folder, song, content)
{
  const plan = path.join(folder, "plans", `${song.name}.json`);
  const wav = `${song.name}.wav`;
  const args = [plan, path.join(folder, wav), ...(content === null ? [] : ["--content", content])];

  process.stdout.write(`[bench] rendering ${song.name}\n`);

  const stdout = await captured(renderer, args);

  return { ...song, wav, sha256: sha256(path.join(folder, wav)), metrics: JSON.parse(stdout) };
}

function readJson(file)
{
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function loadRun(label)
{
  const file = path.join(runsFolder, validLabel(label), "run.json");

  if (!fs.existsSync(file)) {
    throw new Error(`run "${label}" not found (${path.relative(root, file)})`);
  }

  return readJson(file);
}

function fixed(value, digits = 1)
{
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "–";
}

function signed(value, digits = 1)
{
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "–";
  }

  const text = value.toFixed(digits);

  return value > 0 ? `+${text}` : text;
}

function table(header, rows)
{
  return [`| ${header.join(" | ")} |`, `| ${header.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${row.join(" | ")} |`)].join("\n");
}

function metricRow(metrics)
{
  return {
    lufs: metrics.loudness.integratedLufs,
    truePeak: metrics.truePeak16xDb,
    range: metrics.loudnessRangeLu,
    crest: metrics.program.crestFactorDb,
    correlation: metrics.program.stereoCorrelation,
    low: metrics.bandsDb.low,
    mid: metrics.bandsDb.mid,
    high: metrics.bandsDb.high,
    realtime: metrics.realtimeFactor,
    seconds: metrics.durationSeconds,
  };
}

function summaryLine(metrics)
{
  const row = metricRow(metrics);

  return `${fixed(row.lufs)} LUFS · ${fixed(row.truePeak)} dBTP · LRA ${fixed(row.range)} LU · crest ${fixed(row.crest)} dB`;
}

function runReport(manifest)
{
  const rows = manifest.songs.map((song) => {
    const row = metricRow(song.metrics);

    return [
      song.name,
      fixed(row.seconds),
      fixed(row.lufs),
      fixed(row.truePeak),
      fixed(row.range),
      fixed(row.crest),
      fixed(row.correlation, 2),
      `${fixed(row.low)} / ${fixed(row.mid)} / ${fixed(row.high)}`,
      fixed(row.realtime),
      perceptionCell(song.perception),
      song.dependencies.length === 0 ? "synth" : song.dependencies.map((dependency) => dependency.id).join(", "),
      String(song.diagnostics),
      song.sha256.slice(0, 12),
    ];
  });
  const packs = manifest.packs.map((pack) => [pack.id, pack.version, pack.hash.slice(0, 16)]);

  return [
    `# Reference run \`${manifest.label}\``,
    "",
    `- Commit: \`${manifest.git.commit}\`${manifest.git.dirty ? " (uncommitted changes)" : ""}`,
    `- Created: ${manifest.createdAt}`,
    `- Engine: ${manifest.engineVersion}, 48 kHz, block ${manifest.songs[0]?.metrics.engine.blockFrames ?? "–"}, ${
      manifest.songs[0]?.metrics.engine.analysisMethod ?? "–"
    }; no export loudness calibration (as in playback and song export)`,
    `- Parallel renders: ${manifest.jobs ?? 1} (RT × is measured under that load)`,
    `- Sources: \`${path.relative(root, manifest.sources) || manifest.sources}\``,
    `- Content root: \`${manifest.contentRoot ?? "none"}\``,
    `- Agent prompt: ${manifest.prompt.systemChars} system chars, ${manifest.prompt.toolSchemaChars} tool-schema chars`,
    "",
    table(["Song", "Sec", "LUFS", "dBTP", "LRA LU", "Crest dB", "Corr", "Low/Mid/High dB", "RT ×", "PQ/CE/PC/CU", "Content", "Diag", "sha256"], rows),
    "",
    'Bands are mean power per bin below 250 Hz, 250 Hz–4 kHz and above 4 kHz (fixed reference); RT × is render speed against realtime; PQ/CE/PC/CU are Audiobox Aesthetics production quality, content enjoyment, production complexity and content usefulness (1..10, perception pack; coarse model opinions, "–" without the pack); Diag counts score diagnostics (agent-written scores may have some).',
    "",
    packs.length === 0 ? "No content packs installed." : table(["Pack", "Version", "Hash"], packs),
    "",
  ].join("\n");
}

function readWav(file)
{
  const bytes = fs.readFileSync(file);
  let offset = 12;
  let format = null;

  while (offset + 8 <= bytes.length) {
    const id = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const body = offset + 8;

    if (id === "fmt ") {
      format = { tag: bytes.readUInt16LE(body), bits: bytes.readUInt16LE(body + 14) };
    }

    if (id === "data" && format !== null) {
      return decodeSamples(bytes.subarray(body, body + size), format);
    }

    offset = body + size + (size % 2);
  }

  throw new Error(`${file} has no PCM data`);
}

function decodeSamples(data, format)
{
  const width = format.bits / 8;
  const count = Math.floor(data.length / width);
  const samples = new Float64Array(count);
  const isFloat = format.tag === 3 || (format.tag === 0xfffe && format.bits === 32);

  for (let index = 0; index < count; index += 1) {
    const at = index * width;

    if (isFloat) {
      samples[index] = data.readFloatLE(at);
      continue;
    }

    samples[index] = format.bits === 24 ? data.readIntLE(at, 3) / 8388608 : data.readInt16LE(at) / 32768;
  }

  return samples;
}

function nullTest(fileA, fileB)
{
  const a = readWav(fileA);
  const b = readWav(fileB);
  const length = Math.min(a.length, b.length);
  let difference = 0;
  let energyA = 0;
  let energyB = 0;

  for (let index = 0; index < length; index += 1) {
    difference += (a[index] - b[index]) ** 2;
    energyA += a[index] * a[index];
    energyB += b[index] * b[index];
  }

  const reference = Math.max(energyA, energyB);
  const extraSeconds = (b.length - a.length) / 2 / 48_000;

  if (difference === 0) {
    return { residualDb: Number.NEGATIVE_INFINITY, extraSeconds };
  }

  return { residualDb: reference === 0 ? 0 : 10 * Math.log10(difference / reference), extraSeconds };
}

function comparisonMode(folderA, folderB, name)
{
  const eventsA = readJson(path.join(folderA, "plans", `${name}.json`)).events;
  const eventsB = readJson(path.join(folderB, "plans", `${name}.json`)).events;

  return JSON.stringify(eventsA) === JSON.stringify(eventsB) ? "(a) same performance" : "(b) new performance";
}

function sameRender(folderA, folderB, songA, songB)
{
  if (songA.sha256 === songB.sha256) {
    return "identical";
  }

  const { residualDb, extraSeconds } = nullTest(path.join(folderA, songA.wav), path.join(folderB, songB.wav));
  const length = Math.abs(extraSeconds) < 0.001 ? "" : `, length ${signed(extraSeconds)} s`;

  if (residualDb === Number.NEGATIVE_INFINITY) {
    return `same audio${length}`;
  }

  return residualDb <= SAME_RENDER_RESIDUAL_DB ? `null ${fixed(residualDb)} dB${length}` : `differs (null ${fixed(residualDb)} dB${length})`;
}

function matchedGains(lufsA, lufsB)
{
  if (!Number.isFinite(lufsA) || !Number.isFinite(lufsB)) {
    return [1, 1];
  }

  const target = Math.min(lufsA, lufsB);

  return [10 ** ((target - lufsA) / 20), 10 ** ((target - lufsB) / 20)];
}

function compareRuns([labelA, labelB])
{
  const runA = loadRun(labelA);
  const runB = loadRun(labelB);
  const folderA = path.join(runsFolder, labelA);
  const folderB = path.join(runsFolder, labelB);
  const folder = path.join(compareFolder, `${labelA}--${labelB}`);
  const pairs = runA.songs.map((songA) => ({ songA, songB: runB.songs.find((song) => song.name === songA.name) })).filter((pair) => pair.songB !== undefined);
  const onlyInA = runA.songs.filter((songA) => !runB.songs.some((song) => song.name === songA.name));
  const onlyInB = runB.songs.filter((songB) => !runA.songs.some((song) => song.name === songB.name));

  if (pairs.length === 0 && onlyInB.length === 0) {
    throw new Error(`runs "${labelA}" and "${labelB}" share no songs`);
  }

  const speedComparable = (runA.jobs ?? 1) === (runB.jobs ?? 1);
  const rows = pairs.map(({ songA, songB }) => compareRow({ folderA, folderB, songA, songB, speedComparable }));
  const report = [
    `# \`${labelA}\` → \`${labelB}\``,
    "",
    `- A: \`${runA.git.commit.slice(0, 12)}\`${runA.git.dirty ? " (dirty)" : ""}, ${runA.createdAt}`,
    `- B: \`${runB.git.commit.slice(0, 12)}\`${runB.git.dirty ? " (dirty)" : ""}, ${runB.createdAt}`,
    `- Parallel renders: ${runA.jobs ?? 1} → ${runB.jobs ?? 1}${speedComparable ? "" : " (ΔRT × not comparable: n/c)"}`,
    `- Agent prompt: ${runA.prompt.systemChars} → ${runB.prompt.systemChars} system chars, ${runA.prompt.toolSchemaChars} → ${runB.prompt.toolSchemaChars} tool-schema chars`,
    "",
    table(["Song", "Mode", "Render", "ΔLUFS", "ΔdBTP", "ΔLRA", "ΔCrest", "ΔCorr", "ΔLow/Mid/High", "ΔRT ×", "ΔPQ/ΔCE"], rows.map((row) => row.cells)),
    "",
    "Mode (a): identical events, only the sound changed. Mode (b): the performance changed. Render: identical file hash, or the null test over the common length (below −90 dB counts as the same render) plus the length change of B.",
    "",
    "Deltas are B − A. Metrics flag regressions; they do not prove a musical improvement: listen on the A/B page.",
    "",
    ...unmatchedLines(onlyInA, onlyInB),
  ].join("\n");
  const relative = (runFolder, song) => path.relative(folder, path.join(runFolder, song.wav)).split(path.sep).join("/");
  const page = listeningPage({
    title: `${labelA} vs ${labelB}`,
    songs: pairs.map(({ songA, songB }, index) => {
      const [gainA, gainB] = matchedGains(songA.metrics.loudness.integratedLufs, songB.metrics.loudness.integratedLufs);

      return { name: songA.name, a: relative(folderA, songA), b: relative(folderB, songB), gainA, gainB, note: rows[index].mode };
    }).concat(onlyInB.map((songB) => ({ name: songB.name, a: relative(folderB, songB), b: null, note: `new in ${labelB}, no ${labelA} render` }))),
  });

  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "report.md"), report);
  fs.writeFileSync(path.join(folder, "index.html"), page);
  process.stdout.write(`${report}\nWritten to ${path.relative(root, folder)}/ (open index.html for the level-matched A/B page).\n`);
}

function unmatchedLines(onlyInA, onlyInB)
{
  const lines = [];

  if (onlyInB.length > 0) {
    lines.push(`New in B, no A render: ${onlyInB.map((song) => song.name).join(", ")}.`, "");
  }

  if (onlyInA.length > 0) {
    lines.push(`Missing in B: ${onlyInA.map((song) => song.name).join(", ")}.`, "");
  }

  return lines;
}

function compareRow({ folderA, folderB, songA, songB, speedComparable })
{
  const a = metricRow(songA.metrics);
  const b = metricRow(songB.metrics);
  const mode = comparisonMode(folderA, folderB, songA.name);

  return {
    mode,
    cells: [
      songA.name,
      mode,
      sameRender(folderA, folderB, songA, songB),
      signed(b.lufs - a.lufs),
      signed(b.truePeak - a.truePeak),
      signed(b.range - a.range),
      signed(b.crest - a.crest),
      signed(b.correlation - a.correlation, 2),
      `${signed(b.low - a.low)} / ${signed(b.mid - a.mid)} / ${signed(b.high - a.high)}`,
      speedComparable ? signed(b.realtime - a.realtime) : "n/c",
      perceptionDelta(songA.perception, songB.perception),
    ],
  };
}

function perceptionCell(scores)
{
  if (scores === null || scores === undefined) {
    return "–";
  }

  return [scores.quality, scores.enjoyment, scores.complexity, scores.usefulness].map((value) => fixed(value)).join(" / ");
}

function perceptionDelta(a, b)
{
  if (a === null || a === undefined || b === null || b === undefined) {
    return "–";
  }

  return `${signed(b.quality - a.quality)} / ${signed(b.enjoyment - a.enjoyment)}`;
}

function escapeHtml(text)
{
  return String(text).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

function listeningPage({ title, songs })
{
  const data = JSON.stringify(songs).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; --bg: #f7f7f5; --card: #fff; --text: #1d1d1f; --muted: #6b6b70; --line: #ddd; --accent: #2f6fde; }
  @media (prefers-color-scheme: dark) { :root { --bg: #151517; --card: #1f1f23; --text: #ececf0; --muted: #9a9aa3; --line: #34343a; --accent: #6d9cff; } }
  body { margin: 0; padding: 24px 16px; font: 14px/1.5 system-ui, sans-serif; background: var(--bg); color: var(--text); }
  main { max-width: 760px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .muted { color: var(--muted); }
  .song { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; margin: 12px 0; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 8px; }
  button { font: inherit; padding: 4px 12px; border-radius: 6px; border: 1px solid var(--line); background: transparent; color: inherit; cursor: pointer; }
  button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: #fff; }
  input[type=range] { flex: 1; min-width: 160px; }
  audio { width: 100%; }
</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<p class="muted">Pairs are level-matched to the quieter file's LUFS (attenuation only). A/B switches keep the playback position. <label><input type="checkbox" id="blind"> Blind (X/Y)</label></p>
<div id="songs"></div>
</main>
<script>
const songs = ${data};
const container = document.getElementById("songs");
const blind = document.getElementById("blind");
const players = [];

function pauseOthers(current) {
  for (const player of players) {
    if (player !== current) player.pause();
  }
}

function single(song) {
  const card = document.createElement("section");
  card.className = "song";
  card.innerHTML = "<strong></strong> <span class=muted></span>";
  card.querySelector("strong").textContent = song.name;
  card.querySelector("span").textContent = song.note || "";
  const audio = document.createElement("audio");
  audio.controls = true;
  audio.preload = "none";
  audio.src = song.a;
  audio.addEventListener("play", () => pauseOthers(player));
  const player = { pause: () => audio.pause() };
  players.push(player);
  card.append(audio);
  return card;
}

function pair(song) {
  const card = document.createElement("section");
  card.className = "song";
  card.innerHTML = "<strong></strong> <span class=muted></span><div class=row><button data-play>Play</button><button data-side=0></button><button data-side=1></button><input type=range min=0 max=1000 value=0><span data-time class=muted>0:00</span><button data-reveal>Reveal</button><span data-answer class=muted></span></div>";
  card.querySelector("strong").textContent = song.name;
  card.querySelector("span").textContent = song.note || "";
  const sources = [{ src: song.a, gain: song.gainA, label: "A" }, { src: song.b, gain: song.gainB, label: "B" }];
  let order = [0, 1];
  let active = 0;
  let playing = false;
  // Metadata only: a pair's audio loads when it is first played.
  const audios = sources.map((source) => { const audio = new Audio(source.src); audio.preload = "metadata"; return audio; });
  const sideButtons = [...card.querySelectorAll("[data-side]")];
  const play = card.querySelector("[data-play]");
  const seek = card.querySelector("input");
  const time = card.querySelector("[data-time]");
  const answer = card.querySelector("[data-answer]");
  // The audible file is the clock; only the muted one is ever corrected, so a
  // drift fix never seeks (and clicks) the side being judged.
  const audible = () => audios[order[active]];
  const muted = () => audios[order[1 - active]];
  const longest = () => Math.max(audios[0].duration || 0, audios[1].duration || 0);
  // Past the end of the shorter file the one still playing drives the display.
  const clock = () => (audible().ended && !muted().ended ? muted() : audible());

  function names() {
    sideButtons.forEach((button, index) => {
      button.textContent = blind.checked ? (index === 0 ? "X" : "Y") : sources[order[index]].label;
      button.setAttribute("aria-pressed", String(index === active));
    });
    answer.textContent = "";
  }

  function applyVolumes() {
    audios.forEach((audio, index) => { audio.volume = index === order[active] ? Math.min(1, sources[index].gain) : 0; });
  }

  function shuffle() {
    order = blind.checked && Math.random() < 0.5 ? [1, 0] : [0, 1];
    names();
    applyVolumes();
  }

  function follow() {
    const now = audible().currentTime;
    const other = muted();
    if (playing && !audible().ended && !other.ended && now < (other.duration || Infinity) && Math.abs(other.currentTime - now) > 0.04) other.currentTime = now;
  }

  sideButtons.forEach((button, index) => button.addEventListener("click", () => {
    // Both files already run in step, so a switch only moves the volume.
    active = index;
    names();
    applyVolumes();
  }));
  play.addEventListener("click", () => {
    if (playing) {
      player.pause();
      return;
    }
    pauseOthers(player);
    playing = true;
    muted().currentTime = audible().currentTime;
    audios.forEach((audio) => audio.play());
    play.textContent = "Pause";
  });
  seek.addEventListener("input", () => {
    const target = (seek.value / 1000) * longest();
    audios.forEach((audio) => { audio.currentTime = Math.min(target, audio.duration || target); });
  });
  card.querySelector("[data-reveal]").addEventListener("click", () => {
    answer.textContent = blind.checked ? "X = " + sources[order[0]].label + ", Y = " + sources[order[1]].label : "";
  });
  audios.forEach((audio) => {
    audio.addEventListener("timeupdate", () => {
      if (audio !== clock()) return;
      const current = audio.currentTime;
      const duration = longest();
      if (duration > 0) seek.value = String(Math.round((current / duration) * 1000));
      time.textContent = Math.floor(current / 60) + ":" + String(Math.floor(current % 60)).padStart(2, "0");
      follow();
    });
    audio.addEventListener("ended", () => { if (audios.every((element) => element.ended)) player.pause(); });
  });
  const player = { pause: () => { playing = false; audios.forEach((audio) => audio.pause()); play.textContent = "Play"; }, shuffle };
  players.push(player);
  shuffle();
  return card;
}

for (const song of songs) container.append(song.b === null ? single(song) : pair(song));
blind.addEventListener("change", () => players.forEach((player) => player.shuffle && player.shuffle()));
</script>
</body>
</html>
`;
}

async function main()
{
  const options = parseArguments(process.argv.slice(2));

  if (options.help || (options.label === null && options.compare === null)) {
    process.stdout.write(`${usage()}\n`);

    return options.help ? 0 : 1;
  }

  if (options.compare !== null) {
    compareRuns(options.compare);

    return 0;
  }

  await renderRun(options);

  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  process.stderr.write(`[bench] ${error.message}\n`);
  process.exitCode = 1;
}
