#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const targetDir = process.env.CARGO_TARGET_DIR ?? path.join(root, "target", "wasm-parity");
const source = path.join(targetDir, "wasm32-unknown-unknown", "parity", "nodaw_dsp_wasm.wasm");
const destination = path.join(root, "public", "dsp-engine.wasm");

console.log("[wasm-worklet] building nodaw-dsp-wasm (parity profile, wasm32-unknown-unknown)…");
execFileSync("cargo", ["build", "-p", "nodaw-dsp-wasm", "--profile", "parity", "--target", "wasm32-unknown-unknown"], {
  cwd: root,
  env: { ...process.env, CARGO_TARGET_DIR: targetDir },
  stdio: ["ignore", "inherit", "inherit"],
});
fs.copyFileSync(source, destination);
console.log(`[wasm-worklet] wrote ${path.relative(root, destination)} (${fs.statSync(destination).size} bytes)`);
