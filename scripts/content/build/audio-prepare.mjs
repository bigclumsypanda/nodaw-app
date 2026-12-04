import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export function prepareAudio(list, jobs)
{
  fs.writeFileSync(list, JSON.stringify(jobs));

  try {
    const output = execFileSync("cargo", ["run", "-q", "-p", "nodaw-dsp", "--release", "--example", "oneshot_prepare", "--", list], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "inherit"],
    });

    return new Map(output.trim().split("\n").map((line) => JSON.parse(line)).map((report) => [report.output, report]));
  } finally {
    fs.rmSync(list, { force: true });
  }
}
