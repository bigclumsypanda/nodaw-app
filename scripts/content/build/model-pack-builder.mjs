import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { packFileEntries, replacePack, withRevision } from "./pack-files.mjs";
import { downloadPinned } from "./source-archive.mjs";

const MODELS_DIR = path.join(import.meta.dirname, "..", "models");
const EXPORTS = {
  perception: { script: path.join(MODELS_DIR, "export_perception.py"), done: "clap-tokenizer.json" },
  "music-analysis": { script: path.join(MODELS_DIR, "export_music_analysis.py"), done: ".complete" },
  "vocal-separation": { script: path.join(MODELS_DIR, "export_vocal_separation.py"), done: ".complete" },
};

export class ModelPackBuilder
{
  constructor(options)
  {
    this.root = options.root;
    this.cache = path.join(options.root, ".cache");
  }

  build(pack)
  {
    const target = path.join(this.root, pack.id);
    const staging = path.join(this.root, `.building-${pack.id}`);

    fs.mkdirSync(this.cache, { recursive: true });
    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(staging, { recursive: true });

    for (const file of pack.files) {
      const destination = path.join(staging, file.path);

      fs.mkdirSync(path.dirname(destination), { recursive: true });
      this.produce(file, destination);
    }

    const credits = pack.credits.map((line) => (typeof line === "string" ? line : line.text));

    fs.writeFileSync(path.join(staging, "CREDITS.txt"), `${pack.name}\n\n${credits.join("\n")}\n`);

    const origins = new Map(pack.files.map((file) => [file.path, { source: file.source, license: file.license, model: file.model }]));
    const files = packFileEntries(staging).map((entry) => ({ ...entry, ...ModelPackBuilder.defined(origins.get(entry.path) ?? {}) }));
    const manifest = withRevision({
      format: { id: "nodaw/pack", version: 1 },
      id: pack.id,
      name: pack.name,
      version: pack.version,
      license: pack.license,
      files,
      models: pack.models,
    });

    fs.writeFileSync(path.join(staging, "pack.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    replacePack(staging, target);
    console.log(`[content] built ${pack.id}`);

    return target;
  }

  static defined(entry)
  {
    return Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== undefined));
  }

  produce(file, destination)
  {
    if (file.text !== undefined) {
      fs.writeFileSync(destination, file.text);

      return;
    }

    if (file.url !== undefined) {
      const cached = path.join(this.cache, `model-${file.sha256.slice(0, 16)}-${path.basename(file.path)}`);

      downloadPinned(file.url, cached, file.sha256);
      fs.copyFileSync(cached, destination);

      return;
    }

    if (file.export !== undefined) {
      fs.copyFileSync(path.join(this.exported(file.export), path.basename(file.path)), destination);

      return;
    }

    throw new Error(`model pack file ${file.path} has no source`);
  }

  exported(name)
  {
    const entry = EXPORTS[name];

    if (entry === undefined) {
      throw new Error(`unknown model export ${name}`);
    }

    const folder = path.join(this.cache, `${name}-export`);

    if (fs.existsSync(path.join(folder, entry.done))) {
      return folder;
    }

    execFileSync("uv", ["run", "--script", entry.script, folder], { stdio: "inherit" });

    return folder;
  }
}
