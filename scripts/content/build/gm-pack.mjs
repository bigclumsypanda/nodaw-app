import fs from "node:fs";
import path from "node:path";

import { GM_SOURCE, gmInstruments } from "../gm-catalog.mjs";
import { GM_LEVELS } from "../gm-levels.mjs";
import { packFileEntries, replacePack, withRevision } from "./pack-files.mjs";
import { downloadPinned } from "./source-archive.mjs";

export function buildGmPack(root, unmeasured)
{
  const cache = path.join(root, ".cache");
  const bank = path.join(cache, `${GM_SOURCE.packId}-${GM_SOURCE.version}.sf2`);
  const license = path.join(cache, `${GM_SOURCE.packId}-${GM_SOURCE.version}-license.md`);
  const target = path.join(root, GM_SOURCE.packId);
  const staging = path.join(root, `.building-${GM_SOURCE.packId}`);

  fs.mkdirSync(cache, { recursive: true });
  downloadPinned(`${GM_SOURCE.base}/${GM_SOURCE.file}`, bank, GM_SOURCE.sha256);
  downloadPinned(`${GM_SOURCE.base}/${GM_SOURCE.license}`, license, GM_SOURCE.licenseSha256);

  const licenseText = fs.readFileSync(license, "utf8");

  if (!licenseText.includes("MIT license") || fs.statSync(bank).size !== GM_SOURCE.bytes) {
    throw new Error("MuseScore_General no longer matches the verified MIT SF2 release");
  }

  const instruments = gmInstruments(GM_SOURCE.file).map((instrument) => {
    const level = GM_LEVELS[instrument.id];

    if (!Number.isFinite(level) && !unmeasured) {
      throw new Error(`Missing measured level: ${instrument.id} (run pnpm content:report on an --unmeasured build)`);
    }

    return { ...instrument, gainDb: Number.isFinite(level) ? level : 0 };
  });

  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  fs.copyFileSync(bank, path.join(staging, GM_SOURCE.file));
  fs.writeFileSync(path.join(staging, "LICENSE.txt"), licenseText);
  fs.writeFileSync(
    path.join(staging, "CREDITS.txt"),
    `${GM_SOURCE.name}\nAuthor: ${GM_SOURCE.author}\nLicence: MIT\nSource: ${GM_SOURCE.base}/${GM_SOURCE.file}\nVersion: ${GM_SOURCE.version}\nSHA-256: ${GM_SOURCE.sha256}\nAdaptations: none; the SF2 bank is shipped unchanged.\n`,
  );

  const manifest = withRevision({
    format: { id: "nodaw/pack", version: 1 },
    id: GM_SOURCE.packId,
    name: GM_SOURCE.name,
    version: GM_SOURCE.version,
    license: { id: "MIT", author: GM_SOURCE.author, source: `${GM_SOURCE.base}/` },
    files: packFileEntries(staging),
    instruments,
  });

  fs.writeFileSync(path.join(staging, "pack.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  replacePack(staging, target);
  console.log(`[content] ${GM_SOURCE.packId}: ${instruments.length} instruments${unmeasured ? " (unmeasured levels)" : ""}`);

  return target;
}
