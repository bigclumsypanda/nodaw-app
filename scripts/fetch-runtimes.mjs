import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { HOST, RuntimeBuilder } from "./content/build/runtime-builder.mjs";
import { UNCHECKED_BUILDS } from "./content/catalog/runtimes.mjs";

const root = path.resolve(import.meta.dirname, "..");
const dev = process.argv.includes("--dev");
const target = path.join(root, "src-tauri", "runtimes");
const licenses = path.join(target, "licenses");
const builder = new RuntimeBuilder({ cache: path.join(process.env.CARGO_TARGET_DIR ?? path.join(root, "target"), "runtime-cache") });
const supported = RuntimeBuilder.supported();

fs.mkdirSync(licenses, { recursive: true });
// The resource glob needs a file even where this platform has no runtime at all.
fs.writeFileSync(path.join(target, "README.txt"), "Model runtimes NoDAW ships for this platform; written by scripts/fetch-runtimes.mjs. License texts are in licenses/.\n");

for (const id of supported) {
  try {
    const runtime = builder.prepare(id);
    const library = path.join(target, runtime.file);

    if (!fs.existsSync(library) || fs.statSync(library).size !== fs.statSync(runtime.library).size) {
      fs.copyFileSync(runtime.library, library);
    }

    for (const [name, file] of runtime.licenses) {
      fs.copyFileSync(file, path.join(licenses, name));
    }

    console.log(`fetch-runtimes: ${id} ready (${runtime.file})`);
  } catch (error) {
    const unchecked = UNCHECKED_BUILDS[id]?.includes(HOST) ?? false;

    if (!dev && !unchecked) {
      throw error;
    }

    const message = `fetch-runtimes: ${id} skipped on ${HOST}: ${error instanceof Error ? error.message : String(error)}`;

    console.warn(process.env["GITHUB_ACTIONS"] === "true" ? `::warning::${message}` : message);
  }
}

if (supported.length === 0) {
  console.warn(`fetch-runtimes: no model runtime for ${HOST}; the app runs without models`);
}
