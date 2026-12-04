import fs from "node:fs";
import path from "node:path";

import { packFileEntries, replacePack, withRevision } from "./pack-files.mjs";
import { licenseFile } from "./source-archive.mjs";

export class GearPackBuilder
{
  constructor(options)
  {
    this.root = options.root;
  }

  build(pack, source, extract)
  {
    const target = path.join(this.root, pack.id);
    const staging = path.join(this.root, `.building-${pack.id}`);

    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(path.join(staging, "gear"), { recursive: true });

    const gear = pack.gear.map((entry) => {
      const extension = path.extname(entry.file).toLowerCase();
      const kind = extension === ".nam" ? "amp" : "cab";
      const slug = entry.name.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "");
      const relative = `gear/${slug}${extension}`;

      fs.copyFileSync(path.join(extract, entry.file), path.join(staging, relative));

      return { kind, path: relative, name: entry.name, ...(entry.tags === undefined ? {} : { tags: entry.tags }) };
    });

    fs.copyFileSync(path.join(extract, licenseFile(source)), path.join(staging, "LICENSE.txt"));
    fs.writeFileSync(
      path.join(staging, "CREDITS.txt"),
      [
        pack.name,
        `Author: ${source.author}`,
        `Licence: ${source.license.id}`,
        `Source: ${source.homepage}`,
        `Changes: ${pack.changes}.`,
        "",
      ].join("\n"),
    );

    const manifest = withRevision({
      format: { id: "nodaw/pack", version: 1 },
      id: pack.id,
      name: pack.name,
      version: source.version,
      license: { id: source.license.id, author: source.author, source: source.homepage },
      files: packFileEntries(staging),
      gear,
    });

    fs.writeFileSync(path.join(staging, "pack.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    replacePack(staging, target);
    console.log(`[content] ${pack.id}: ${gear.length} captures and IRs`);

    return target;
  }
}
