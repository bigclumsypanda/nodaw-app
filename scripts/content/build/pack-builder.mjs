import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { SAMPLE_LIBRARY_CHAIN_LEVELS, SAMPLE_LIBRARY_LEVELS } from "../sample-library-levels.mjs";
import { SAMPLE_LIBRARY_TUNING } from "../sample-library-tuning.mjs";
import { preprocessSfz } from "../sfz-preprocessor.mjs";
import { retuneRegions } from "../sfz-tuning.mjs";
import { containedFile, fitBytes, packFileEntries, replacePack, withRevision } from "./pack-files.mjs";
import { licenseFile } from "./source-archive.mjs";

const MAX_PACK_FILES = 4096;
const MAX_MANIFEST_BYTES = 1024 * 1024;

export class PackBuilder
{
  constructor(options)
  {
    this.root = options.root;
    this.unmeasured = options.unmeasured;
  }

  build(pack, source, extract)
  {
    const target = path.join(this.root, pack.id);
    const staging = path.join(this.root, `.building-${pack.id}`);
    const samples = new SampleCopier(extract, staging);

    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(path.join(staging, "samples"), { recursive: true });

    const instruments = pack.instruments.flatMap((instrument) => this.instrument(instrument, extract, staging, samples));

    fs.copyFileSync(path.join(extract, licenseFile(source)), path.join(staging, "LICENSE.txt"));
    fs.writeFileSync(path.join(staging, "CREDITS.txt"), credits(pack, source));

    const manifest = withRevision({
      format: { id: "nodaw/pack", version: 1 },
      id: pack.id,
      name: pack.name,
      version: source.version,
      license: { id: source.license.id, author: source.author, source: sourcePage(source) },
      files: packFileEntries(staging),
      instruments,
    });
    const manifestText = manifestJson(manifest);

    if (manifest.files.length > MAX_PACK_FILES || Buffer.byteLength(manifestText) > MAX_MANIFEST_BYTES) {
      throw new Error(`Prepared pack exceeds NoDAW bounds: ${pack.id}`);
    }

    fs.writeFileSync(path.join(staging, "pack.json"), manifestText);
    replacePack(staging, target);
    console.log(`[content] ${pack.id}: ${instruments.length} instruments, ${samples.count} recorded samples`);

    return target;
  }

  instrument(instrument, extract, staging, samples)
  {
    const slug = instrument.id.split("/")[1];
    const levels = this.measuredLevels(instrument);
    const flatten = (entry, sfz) => this.flatten(instrument, extract, entry, path.join(staging, sfz), samples);
    const articulations = articulationLayers(instrument, levels, (entry, name) => flatten(entry, `${slug}-${name}.sfz`));
    const defaultLayer = articulations?.[instrument.defaultArticulation];
    const sfz = defaultLayer?.path ?? `${slug}.sfz`;
    const text = defaultLayer?.path === undefined ? flatten(instrument.entry, sfz) : fs.readFileSync(path.join(staging, sfz), "utf8");
    const level = defaultLayer?.gainDb ?? (typeof levels === "number" ? levels : levels[instrument.defaultArticulation]);

    const centers = [...text.matchAll(/\bpitch_keycenter\s*=\s*(\d+)/gu)].map((match) => Number(match[1]));
    const range = instrument.range ?? (centers.length === 0 ? "" : ` Sample centers MIDI ${Math.min(...centers)}–${Math.max(...centers)}.`);

    const base = {
      id: instrument.id,
      name: instrument.name,
      path: sfz,
      roles: instrument.roles,
      tags: [...new Set(instrument.tags)],
      description: fitBytes(`${instrument.description}${range}`, 240),
      gainDb: level,
      ...(instrument.drumMap === undefined ? {} : { drumMap: instrument.drumMap }),
      ...(articulations === undefined ? {} : { articulations, defaultArticulation: instrument.defaultArticulation }),
      ...(instrument.dynamicsCc === undefined ? {} : { dynamicsCc: instrument.dynamicsCc }),
      ...(instrument.vibratoCc === undefined ? {} : { vibratoCc: instrument.vibratoCc }),
      ...(instrument.defaultChain === undefined ? {} : { defaultChain: instrument.defaultChain, ...this.chainLevel(instrument.id) }),
      ...(instrument.playable === undefined ? {} : { playableRange: instrument.playable }),
      ...(instrument.tuning === undefined ? {} : { tuning: instrument.tuning }),
    };

    return [base, ...(instrument.variants ?? []).map((variant) => this.chainVariant(base, variant))];
  }

  flatten(instrument, extract, entryReference, output, samples)
  {
    const entry = containedFile(extract, entryReference);
    const entryDirectory = instrument.sampleBase === undefined ? path.dirname(entry) : path.join(extract, instrument.sampleBase);
    let defaultPath = "";

    const rewriteSamples = (line) =>
      line.replace(/\b(default_path|sample)\s*=\s*(?:"([^"]*)"|([^\r\n]*?)(?=\s+[A-Za-z_][\w]*\s*=|\s*<|$))/gu, (_match, opcode, quoted, bare) => {
        const value = (quoted ?? bare).trim();

        if (opcode === "default_path") {
          defaultPath = value;

          return "";
        }

        if (value === "*silence") {
          return `sample=${samples.silence()}`;
        }

        if (value.startsWith("*")) {
          return `sample=${value}`;
        }

        return `sample=${samples.copy(path.relative(extract, path.resolve(entryDirectory, defaultPath.replaceAll("\\", "/"), value.replaceAll("\\", "/"))))}`;
      });

    const flat = preprocessSfz(entry, {
      definitions: instrument.definitions ?? [],
      omitIncludes: instrument.omitIncludes ?? [],
      resolveInclude: (reference) => containedFile(extract, path.relative(extract, path.resolve(entryDirectory, reference))),
    });

    const corrections = this.unmeasured ? {} : (SAMPLE_LIBRARY_TUNING[instrument.id] ?? {});
    const dropped = dropOpcodes(instrument);
    const text = retuneRegions([...noteOffset(instrument), ...headerOrphans(flat), ...flat.split("\n").map(rewriteSamples).map(dropped), ...controlDefaults(instrument)].join("\n"), corrections);

    fs.writeFileSync(output, `${text}\n`);

    return text;
  }

  chainVariant(base, variant)
  {
    const [pack, slug] = base.id.split("/");
    const id = `${pack}/${slug === "clean" ? variant.slug : `${slug}-${variant.slug}`}`;

    return {
      ...base,
      id,
      name: `${base.name.replace(/ \(.*\)$/u, "")} (${variant.name})`,
      tags: [...new Set([...base.tags.filter((tag) => tag !== "clean"), ...variant.tags])].slice(0, 16),
      defaultChain: variant.chain,
      ...this.chainLevel(id),
    };
  }

  chainLevel(id)
  {
    const level = SAMPLE_LIBRARY_CHAIN_LEVELS[id];

    if (!Number.isFinite(level) && !this.unmeasured) {
      throw new Error(`Missing measured chain level: ${id} (run the instrument_chains test on an --unmeasured build)`);
    }

    return Number.isFinite(level) ? { chainGainDb: level } : {};
  }

  measuredLevels(instrument)
  {
    const level = SAMPLE_LIBRARY_LEVELS[instrument.id];
    const layered = Object.keys(instrument.articulations ?? {}).filter((name) => instrument.articulations[name].entry !== undefined);
    const names = layered.length === 0 || layered.includes(instrument.defaultArticulation) ? layered : [instrument.defaultArticulation, ...layered];
    const measured = names.length === 0 ? Number.isFinite(level) : names.every((name) => Number.isFinite(level?.[name]));

    if (!measured && !this.unmeasured) {
      throw new Error(`Missing measured level: ${instrument.id} (run pnpm content:report on an --unmeasured build)`);
    }

    if (names.length === 0) {
      return Number.isFinite(level) ? level : 0;
    }

    return Object.fromEntries(names.map((name) => [name, Number.isFinite(level?.[name]) ? level[name] : 0]));
  }
}

class SampleCopier
{
  constructor(extract, staging)
  {
    this.extract = extract;
    this.staging = staging;
    this.copied = new Map();
  }

  get count()
  {
    return this.copied.size;
  }

  copy(reference)
  {
    const sourceFile = containedFile(this.extract, reference);
    const previous = this.copied.get(sourceFile);

    if (previous !== undefined) {
      return previous;
    }

    checkAudioHeader(sourceFile);

    const name = crypto.createHash("sha256").update(path.relative(this.extract, sourceFile).replaceAll(path.sep, "/")).digest("hex").slice(0, 24);
    const relative = `samples/${name}${path.extname(sourceFile).toLowerCase()}`;

    fs.copyFileSync(sourceFile, path.join(this.staging, relative));
    this.copied.set(sourceFile, relative);

    return relative;
  }

  silence()
  {
    const relative = "samples/silence.wav";
    const wav = Buffer.alloc(44 + 128);

    wav.write("RIFF", 0);
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(48000, 24);
    wav.writeUInt32LE(96000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(128, 40);
    fs.writeFileSync(path.join(this.staging, relative), wav);

    return relative;
  }
}

function checkAudioHeader(file)
{
  const extension = path.extname(file).toLowerCase();

  if (extension !== ".wav" && extension !== ".flac") {
    return;
  }

  const header = Buffer.alloc(12);
  const descriptor = fs.openSync(file, "r");

  try {
    fs.readSync(descriptor, header, 0, 12, 0);
  } finally {
    fs.closeSync(descriptor);
  }

  const intact = extension === ".flac" ? header.toString("ascii", 0, 4) === "fLaC" : header.toString("ascii", 0, 4) === "RIFF" && header.readUInt32LE(4) + 8 === fs.statSync(file).size;

  if (!intact) {
    throw new Error(`Corrupt ${extension.slice(1).toUpperCase()} (header does not match the file): ${file}`);
  }
}

function articulationLayers(instrument, levels, flatten)
{
  if (instrument.articulations === undefined) {
    return undefined;
  }

  return Object.fromEntries(
    Object.entries(instrument.articulations).map(([name, form]) => {
      if (form.entry === undefined) {
        return [name, form];
      }

      const { entry, ...switches } = form;

      flatten(entry, name);

      return [name, { path: `${instrument.id.split("/")[1]}-${name}.sfz`, gainDb: levels[name], ...switches }];
    }),
  );
}

function noteOffset(instrument)
{
  return instrument.noteOffset === undefined ? [] : ["<control>", `note_offset=${instrument.noteOffset}`];
}

function headerOrphans(flat)
{
  const first = flat.split("\n").map((line) => line.trim()).find((line) => line !== "");

  return first === undefined || first.startsWith("<") ? [] : ["<global>"];
}

function dropOpcodes(instrument)
{
  const names = instrument.dropOpcodes ?? [];

  if (names.length === 0) {
    return (line) => line;
  }

  const pattern = new RegExp(`(^|\\s)(${names.join("|")})\\s*=\\s*\\S+`, "gu");

  return (line) => line.replace(pattern, "$1").replace(/\s+$/u, "");
}

function controlDefaults(instrument)
{
  const entries = Object.entries(instrument.controlDefaults ?? {});

  return entries.length === 0 ? [] : ["<control>", ...entries.map(([controller, value]) => `set_cc${controller}=${value}`)];
}

function credits(pack, source)
{
  const omitted = pack.instruments.flatMap((instrument) => instrument.omitIncludes ?? []);
  const pinned = pack.instruments.some((instrument) => instrument.controlDefaults !== undefined);
  const decoded = pack.instruments.some((instrument) => instrument.notes !== undefined);
  const changes = [
    ...(decoded ? ["SFZ mapping written by NoDAW from the file names", "MP3 notes decoded to 16-bit 48 kHz WAV with leading and trailing silence trimmed"] : []),
    "portable sample paths",
    "includes and defines flattened into one SFZ per instrument",
    "silent WAV for choke regions",
    ...(omitted.length === 0 ? [] : [`mic positions not loaded: ${omitted.join(", ")}`]),
    ...(pinned ? ["controller defaults pinned (kit faders, mic blend, legato mode, pre-note noise)"] : []),
    ...(pack.instruments.some((instrument) => instrument.noteOffset !== undefined) ? ["keys shifted to concert pitch (note_offset)"] : []),
    ...(pack.instruments.some((instrument) => SAMPLE_LIBRARY_TUNING[instrument.id] !== undefined) ? ["measured pitch corrections per key center (tune)"] : []),
  ];

  return [
    pack.name,
    `Author: ${source.author}`,
    `Licence: ${source.license.id}${source.license.deed === undefined ? "" : ` (${source.license.deed})`}`,
    `Source: ${sourcePage(source)}`,
    ...pinnedDownload(source),
    `Changes: ${changes.join("; ")}.${decoded ? "" : " Audio recordings are unchanged."}`,
    "",
  ].join("\n");
}

function sourcePage(source)
{
  return source.homepage ?? `https://github.com/${source.repo}`;
}

function pinnedDownload(source)
{
  if (source.files !== undefined) {
    return [`Files: ${source.files.base} (each pinned by SHA-256 in the catalog)`];
  }

  if (source.archives !== undefined) {
    return source.archives.map((archive) => `Archive: ${archive.url} (SHA-256 ${archive.sha256})`);
  }

  return [source.release === undefined ? `Commit: ${source.commit}` : `Release: ${source.release}`, `Archive SHA-256: ${source.sha256}`];
}

function manifestJson(manifest)
{
  const files = manifest.files.map((file) => `    ${JSON.stringify(file)}`).join(",\n");

  return `${JSON.stringify({ ...manifest, files: "@files" }, null, 2).replace('"@files"', `[\n${files}\n  ]`)}\n`;
}
