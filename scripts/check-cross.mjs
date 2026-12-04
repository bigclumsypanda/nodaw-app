#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import process from "node:process";

const TARGETS = {
  linux: "x86_64-unknown-linux-gnu",
  win32: "x86_64-pc-windows-msvc",
  darwin: "aarch64-apple-darwin",
};

const CHECKS = [
  ["-p", "nodaw-plugin-ipc", "-p", "nodaw-plugin-host", "--all-targets"],
  ["-p", "nodaw-dsp", "--lib", "--no-default-features", "--features", "plaits"],
];

const others = Object.entries(TARGETS).filter(([platform]) => platform !== process.platform).map(([, target]) => target);
const env = { ...process.env, CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR ?? "target/cross-check" };
let failed = false;

for (const target of others) {
  for (const check of CHECKS) {
    const args = ["clippy", "--manifest-path", "Cargo.toml", "--target", target, ...check, "--", "-D", "warnings"];

    console.log(`cargo ${args.join(" ")}`);

    const result = spawnSync("cargo", args, { stdio: "inherit", env });

    failed ||= result.status !== 0;
  }
}

process.exit(failed ? 1 : 0);
