import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));

function walk(directory: string, extensions: ReadonlySet<string>): string[]
{
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);

    if (statSync(path).isDirectory()) {
      return walk(path, extensions);
    }

    return extensions.has(extname(path)) ? [path] : [];
  });
}

function read(relative: string): string
{
  return readFileSync(join(REPO_ROOT, relative), "utf8");
}

describe("plugin host boundary", () => {
  it("gives the webview no way to run programs", () => {
    const capabilities = walk(join(REPO_ROOT, "src-tauri", "capabilities"), new Set([".json", ".json5"])).map((file) => readFileSync(file, "utf8")).join("\n");
    const packageJson = JSON.parse(read("package.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const dependencies = Object.keys({ ...packageJson.dependencies, ...packageJson.devDependencies });

    expect(capabilities).not.toMatch(/"(?:shell|process):/u);
    expect(dependencies.filter((name) => /plugin-shell|plugin-process/u.test(name))).toEqual([]);
    expect(read("src-tauri/Cargo.toml")).not.toMatch(/tauri-plugin-(?:shell|process)/u);
  });

  it("keeps the helper out of webview code", () => {
    const offenders = walk(join(REPO_ROOT, "src"), new Set([".ts", ".tsx"])).filter((file) => readFileSync(file, "utf8").includes("nodaw-plugin-host"));

    expect(offenders).toEqual([]);
  });

  it("starts the helper only from the protocol crate, and no plugin command takes a program", () => {
    const rust = walk(join(REPO_ROOT, "src-tauri", "src"), new Set([".rs"])).filter((file) => !file.endsWith("tests.rs"));
    const spawners = rust.filter((file) => /Command::new\([^)]*plugin|helper_process\(/u.test(readFileSync(file, "utf8")));
    const commands = read("src-tauri/src/commands/plugins.rs");
    const requestFields = [...commands.matchAll(/pub struct \w+Request \{([^}]*)\}/gu)].flatMap((match) => [...(match[1] ?? "").matchAll(/pub (\w+):/gu)].map((field) => field[1]));

    expect(spawners).toEqual([]);
    expect(requestFields.filter((field) => /^(?:binary|program|exe|executable|args|arguments|env|environment|command)$/u.test(field ?? ""))).toEqual([]);
    expect(read("crates/plugin-ipc/src/client.rs")).toContain("crate::process::helper_process(binary)");
  });

  it("clears the helper's environment down to an allowlist without NoDAW's or secrets", () => {
    const process = read("crates/plugin-ipc/src/process.rs");
    const list = /pub const ENV_ALLOWLIST: &\[&str\] = &\[([\s\S]*?)\];/u.exec(process)?.[1] ?? "";
    const names = [...list.matchAll(/"([^"]+)"/gu)].map((match) => match[1] ?? "");

    expect(process).toContain(".env_clear()");
    expect(names.length).toBeGreaterThan(10);
    expect(names.filter((name) => /NODAW|TAURI|KEY|TOKEN|SECRET|PASSWORD|STRONGHOLD/iu.test(name))).toEqual([]);
  });
});
