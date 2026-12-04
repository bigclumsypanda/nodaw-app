#!/usr/bin/env node
import { spawn } from "node:child_process";
import process from "node:process";

const scripts = process.argv.slice(2);

if (scripts.length === 0) {
  throw new Error("usage: run-parallel <script> [<script> …]");
}

function run(script)
{
  const started = performance.now();

  return new Promise((resolve) => {
    const child = spawn("pnpm", ["run", "--silent", script], { shell: process.platform === "win32", env: { ...process.env, FORCE_COLOR: "1" } });
    const output = [];

    child.stdout.on("data", (chunk) => output.push(chunk));
    child.stderr.on("data", (chunk) => output.push(chunk));
    child.on("close", (code) => {
      const seconds = (performance.now() - started) / 1000;

      process.stdout.write(`\n── ${script} (${code === 0 ? "ok" : `failed, exit ${code}`}, ${seconds.toFixed(1)} s) ──\n`);
      process.stdout.write(Buffer.concat(output));
      resolve({ script, code, seconds });
    });
  });
}

const results = await Promise.all(scripts.map((script) => run(script)));
const failed = results.filter((result) => result.code !== 0);

process.stdout.write(`\n${results.map((result) => `${result.code === 0 ? "✓" : "✗"} ${result.script} ${result.seconds.toFixed(1)} s`).join("\n")}\n`);
process.exitCode = failed.length === 0 ? 0 : 1;
