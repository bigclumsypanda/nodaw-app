#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from "node:child_process";
import process from "node:process";

const CONTENT_PATHS = [
  "crates/dsp/src/sampler/",
  "crates/dsp/src/soundfont/",
  "crates/dsp/src/drums/",
  "crates/dsp/src/fx/",
  "crates/dsp/src/amp/",
  "crates/dsp/tests/content_",
  "crates/dsp/tests/instrument_chains.rs",
  "crates/sfizz-sys/",
  "crates/fx-sys/",
  "vendor/rustysynth/",
  "scripts/content/",
  "src-tauri/src/content/",
  "tests/Application/Audio/Config/preset-plans.fixture.json",
  "tests/Application/Audio/Config/instrument-chains.fixture.json",
  ".config/nextest.toml",
];

const RENDER_PATHS = [
  "crates/dsp/",
  "crates/sfizz-sys/",
  "crates/fx-sys/",
  "vendor/",
  "src-tauri/src/commands/",
  "src-tauri/src/plugin_install/",
  "tests/Application/Audio/Config/",
  "Cargo.toml",
  "Cargo.lock",
  ".config/nextest.toml",
];

const MANIFEST = ["--manifest-path", "Cargo.toml"];

const CARGO = process.platform === "win32" ? ["cargo"] : ["nice", "-n", "10", "cargo"];

function changedPaths()
{
  const status = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { encoding: "utf8" });

  return status.split("\n").filter((line) => line.length > 3).map((line) => line.slice(3).split(" -> ").pop());
}

function tier()
{
  if (process.argv.includes("--full") || process.env.NODAW_FULL_TESTS === "1") {
    return { profile: "full", reason: "--full" };
  }

  const changed = changedPaths();
  const content = changed.find((path) => CONTENT_PATHS.some((prefix) => path.startsWith(prefix)));

  if (content !== undefined) {
    return { profile: "full", reason: content };
  }

  const render = changed.find((path) => RENDER_PATHS.some((prefix) => path.startsWith(prefix)));

  if (render !== undefined) {
    return { profile: "render", reason: render };
  }

  return { profile: "default", reason: "no engine, export or content change" };
}

function cargo(args)
{
  const result = spawnSync(CARGO[0], [...CARGO.slice(1), ...args], { stdio: "inherit" });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function clippy()
{
  return new Promise((resolve) => {
    const child = spawn(CARGO[0], [...CARGO.slice(1), "clippy", ...MANIFEST, "--workspace", "--all-targets", "--color", "always", "--", "-D", "warnings"], {
      env: { ...process.env, CARGO_TARGET_DIR: "target/clippy" },
    });
    const output = [];

    child.stdout.on("data", (chunk) => output.push(chunk));
    child.stderr.on("data", (chunk) => output.push(chunk));
    child.on("close", (code) => resolve({ code, output: Buffer.concat(output) }));
  });
}

const { profile, reason } = tier();

cargo(["fmt", ...MANIFEST, "--all", "--check"]);

const linted = clippy();

process.stdout.write(`[check:rust] tests: ${profile} (${reason}); pnpm check:rust:full runs every test\n`);
cargo(["nextest", "run", ...MANIFEST, "--workspace", "--no-fail-fast", "--profile", profile]);
cargo(["nextest", "run", ...MANIFEST, "-p", "nodaw-dsp", "--no-default-features", "--features", "plaits", "--test", "native_fx_stand_in"]);
cargo(["test", ...MANIFEST, "-p", "nodaw-plugin-ipc", "--doc"]);

const { code, output } = await linted;

if (code !== 0) {
  process.stdout.write(output);
  process.exit(code ?? 1);
}
