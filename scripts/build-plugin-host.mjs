import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "..");
const dev = process.argv.includes("--dev");
const targetDir = process.env.CARGO_TARGET_DIR ?? path.join(root, "target");
const suffix = process.platform === "win32" ? ".exe" : "";

function fail(message)
{
  console.error(`build-plugin-host: ${message}`);
  process.exit(1);
}

function cargoVersion(manifest)
{
  return /^version\s*=\s*"([^"]+)"/mu.exec(fs.readFileSync(path.join(root, manifest), "utf8"))?.[1];
}

const appVersion = cargoVersion("src-tauri/Cargo.toml");
const helperVersion = cargoVersion("crates/plugin-host/Cargo.toml");

if (appVersion === undefined || appVersion !== helperVersion) {
  fail(`the helper (${helperVersion}) must be versioned with the app (${appVersion})`);
}

const built = path.join(targetDir, dev ? "debug" : "release", `nodaw-plugin-host${suffix}`);

// Windows refuses to replace a running executable but allows renaming it, so a running helper moves aside.
function moveRunningHelperAside()
{
  const folder = path.dirname(built);
  const name = path.basename(built);

  for (const old of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
    if (old.startsWith(`${name}.old-`)) {
      try {
        fs.rmSync(path.join(folder, old), { force: true });
      } catch {
      }
    }
  }

  try {
    fs.closeSync(fs.openSync(built, "r+"));
  } catch (error) {
    if (error.code === "EBUSY" || error.code === "EPERM") {
      fs.renameSync(built, `${built}.old-${Date.now()}`);
    }
  }
}

if (process.platform === "win32") {
  moveRunningHelperAside();
}

execFileSync("cargo", ["build", "-p", "nodaw-plugin-host", ...(dev ? [] : ["--release"])], { cwd: root, stdio: "inherit" });
const reported = JSON.parse(execFileSync(built, ["version"], { encoding: "utf8" }));

if (reported.version !== appVersion) {
  fail(`the built helper reports ${reported.version}, expected ${appVersion}`);
}

if (dev) {
  console.log(`build-plugin-host: dev helper ${reported.version} (protocol ${reported.protocol}) at ${path.relative(root, built)}`);
  process.exit(0);
}

const triple = /^host:\s*(\S+)$/mu.exec(execFileSync("rustc", ["-vV"], { encoding: "utf8" }))?.[1];

if (triple === undefined) {
  fail("cannot read the host target triple from `rustc -vV`");
}

const destination = path.join(root, "src-tauri", "binaries", `nodaw-plugin-host-${triple}${suffix}`);

fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.copyFileSync(built, destination);
console.log(`build-plugin-host: ${reported.version} (protocol ${reported.protocol}) → ${path.relative(root, destination)}`);
