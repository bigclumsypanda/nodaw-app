#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { benchModels, CORE_EXAMPLES, fixtureModels } from "./nam/fixture-models.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = path.join(root, "target", "nam-reference");
const fixtures = path.join(root, "crates", "dsp", "tests", "fixtures", "nam");

const CORE = { url: "https://github.com/sdatkinson/NeuralAmpModelerCore.git", commit: "0b3d3c97b0859a3a8c92a8628c4dd89a25eb5842" };
const EIGEN = { url: "https://gitlab.com/libeigen/eigen.git", commit: "bc3b39870ecb690a623a3f49149a358b95c5781d" };

const FRAMES = 12_000;

function checkout(name, { url, commit })
{
  const dir = path.join(work, name);

  if (fs.existsSync(path.join(dir, ".git"))) {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();

    if (head === commit) {
      return dir;
    }

    fs.rmSync(dir, { recursive: true, force: true });
  }

  fs.mkdirSync(dir, { recursive: true });
  execFileSync("git", ["init", "--quiet"], { cwd: dir });
  execFileSync("git", ["fetch", "--quiet", "--depth", "1", url, commit], { cwd: dir, stdio: "inherit" });
  execFileSync("git", ["checkout", "--quiet", "FETCH_HEAD"], { cwd: dir });
  return dir;
}

function sources(dir)
{
  return fs.readdirSync(dir, { recursive: true }).filter((file) => file.endsWith(".cpp")).map((file) => path.join(dir, file));
}

function build(core, eigen)
{
  const binary = path.join(work, "render_reference");
  const main = path.join(root, "scripts", "nam", "render_reference.cpp");
  const inputs = [main, ...sources(path.join(core, "NAM"))];
  const newest = Math.max(...inputs.map((file) => fs.statSync(file).mtimeMs));

  if (fs.existsSync(binary) && fs.statSync(binary).mtimeMs > newest) {
    return binary;
  }

  console.log("[nam-reference] building the Core reference renderer…");
  execFileSync("c++", [
    "-std=c++20",
    "-O2",
    "-DNAM_ENABLE_A2_FAST",
    "-DNDEBUG",
    `-I${core}`,
    `-I${path.join(core, "NAM")}`,
    `-I${path.join(core, "Dependencies", "nlohmann")}`,
    `-I${eigen}`,
    ...inputs,
    "-o",
    binary,
  ], { stdio: "inherit" });
  return binary;
}

function testSignal()
{
  const signal = new Float32Array(FRAMES);
  let seed = 12345;
  const noise = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed / 4294967296 * 2 - 1;
  };

  for (let i = 0; i < FRAMES; i++) {
    const t = i / 48_000;
    const pluck = [82.4, 164.8, 247.2, 329.6].reduce((sum, frequency, index) => sum + Math.sin(2 * Math.PI * frequency * t) * Math.exp(-t * (3 + index * 2)) / (index + 1), 0);
    const burst = i > 6000 && i < 7200 ? noise() * 0.6 * Math.exp(-(i - 6000) / 300) : 0;
    signal[i] = Math.fround(0.7 * pluck + burst);
  }

  return signal;
}

function render(binary, model, output, slim)
{
  execFileSync(binary, [...(slim === undefined ? [] : ["--slim", String(slim)]), model, path.join(fixtures, "input.f32"), output], { stdio: ["ignore", "inherit", "inherit"] });
}

fs.mkdirSync(work, { recursive: true });
fs.mkdirSync(fixtures, { recursive: true });

const core = checkout("core", CORE);
const eigen = checkout("eigen", EIGEN);
const binary = build(core, eigen);

fs.writeFileSync(path.join(fixtures, "input.f32"), Buffer.from(testSignal().buffer));
fs.copyFileSync(path.join(core, "LICENSE"), path.join(fixtures, "LICENSE-NeuralAmpModelerCore.txt"));

const bench = path.join(work, "bench");
fs.mkdirSync(bench, { recursive: true });

for (const { name, model } of benchModels()) {
  fs.writeFileSync(path.join(bench, `${name}.nam`), JSON.stringify(model));
}

for (const { name, model } of fixtureModels()) {
  const file = path.join(fixtures, `${name}.nam`);
  fs.writeFileSync(file, `${JSON.stringify(model)}${os.EOL}`);
  render(binary, file, path.join(fixtures, `${name}.ref.f32`));
  console.log(`[nam-reference] ${name}`);
}

for (const { file, slim } of CORE_EXAMPLES) {
  const name = `core-${path.basename(file, ".nam").replaceAll("_", "-")}`;
  const target = path.join(fixtures, `${name}.nam`);
  fs.copyFileSync(path.join(core, "example_models", file), target);
  render(binary, target, path.join(fixtures, `${name}${slim === undefined ? "" : `.slim-${slim}`}.ref.f32`), slim);
  console.log(`[nam-reference] ${name}${slim === undefined ? "" : ` (slim ${slim})`}`);
}
