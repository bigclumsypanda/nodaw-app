#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const STEPS = 16;
const MIN_HITS = 12;
const MAX_OFFSET = 0.45;

const FITS = {
  rock: { styles: ["rock", "pop", "punk"], grid: 16 },
  funk: { styles: ["funk"], grid: 16 },
  hiphop: { styles: ["hiphop"], grid: 16 },
  laidback: { styles: ["soul", "neworleans", "gospel"], grid: 16 },
  latin: { styles: ["latin", "afrocuban", "afrobeat", "highlife"], grid: 16 },
  jazz: { styles: ["jazz", "blues"], grid: 8 },
};

const LANES = new Map([
  [35, "kick"],
  [36, "kick"],
  [37, "snare"],
  [38, "snare"],
  [39, "snare"],
  [40, "snare"],
  [22, "hat"],
  [26, "hat"],
  [42, "hat"],
  [44, "hat"],
  [46, "hat"],
  [51, "hat"],
  [53, "hat"],
  [59, "hat"],
  [41, "perc"],
  [43, "perc"],
  [45, "perc"],
  [47, "perc"],
  [48, "perc"],
  [50, "perc"],
  [49, "perc"],
  [52, "perc"],
  [55, "perc"],
  [57, "perc"],
]);

function parseArguments(argv)
{
  const options = { dataset: null, report: false, out: path.resolve(import.meta.dirname, "../../src/Domain/Music/Expansion/Config/GrooveFitData.ts") };

  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--report") {
      options.report = true;
      continue;
    }

    if (argv[index] === "--dataset" || argv[index] === "--out") {
      options[argv[index].slice(2)] = path.resolve(argv[index + 1] ?? "");
      index += 1;
    }
  }

  if (options.dataset === null) {
    throw new Error("--dataset <path to the unpacked groove folder> is required");
  }

  return options;
}

function readNotes(file)
{
  const bytes = fs.readFileSync(file);
  const division = bytes.readUInt16BE(12);
  const notes = [];
  let offset = 14;

  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(offset + 4);
    const end = offset + 8 + length;

    if (bytes.toString("ascii", offset, offset + 4) === "MTrk") {
      readTrack(bytes, offset + 8, end, division, notes);
    }

    offset = end;
  }

  return notes;
}

function readTrack(bytes, start, end, division, notes)
{
  let position = start;
  let ticks = 0;
  let status = 0;
  const readVariable = () => {
    let value = 0;
    let byte;

    do {
      byte = bytes[position];
      position += 1;
      value = (value << 7) | (byte & 0x7f);
    } while (byte & 0x80);

    return value;
  };

  while (position < end) {
    ticks += readVariable();

    const byte = bytes[position];

    if (byte === 0xff) {
      position += 2;
      position += readVariable();
      continue;
    }

    if (byte === 0xf0 || byte === 0xf7) {
      position += 1;
      position += readVariable();
      continue;
    }

    if (byte & 0x80) {
      status = byte;
      position += 1;
    }

    const kind = status & 0xf0;
    const first = bytes[position];
    const twoBytes = kind !== 0xc0 && kind !== 0xd0;
    const second = twoBytes ? bytes[position + 1] : 0;

    position += twoBytes ? 2 : 1;

    if (kind === 0x90 && second > 0) {
      notes.push({ beat: ticks / division, pitch: first, velocity: second });
    }
  }
}

const PHASE_STEPS = 96;

function barOrigin(notes)
{
  const pulse = notes.filter((note) => ["kick", "snare", "hat"].includes(LANES.get(note.pitch)));
  let phase = 0;
  let best = Number.NEGATIVE_INFINITY;

  for (let step = 0; step < PHASE_STEPS; step += 1) {
    const candidate = step / PHASE_STEPS;
    const score = pulse.reduce((sum, note) => sum + Math.cos(2 * Math.PI * (note.beat - candidate)), 0);

    if (score > best) {
      best = score;
      phase = candidate;
    }
  }

  let origin = phase;
  let bestBackbeat = Number.NEGATIVE_INFINITY;

  for (let beat = 0; beat < 4; beat += 1) {
    const candidate = phase + beat;
    const score = notes.reduce((sum, note) => sum + backbeatWeight(note, candidate), 0);

    if (score > bestBackbeat) {
      bestBackbeat = score;
      origin = candidate;
    }
  }

  return origin;
}

function backbeatWeight(note, origin)
{
  const beatInBar = Math.round(note.beat - origin);
  const onBeat = Math.abs(note.beat - origin - beatInBar) < 0.15;

  if (!onBeat) {
    return 0;
  }

  const backbeat = ((beatInBar % 4) + 4) % 4 % 2 === 1;
  const lane = LANES.get(note.pitch);

  if (lane === "snare" || note.pitch === 44) {
    return backbeat ? 1 : -1;
  }

  if (lane === "kick") {
    return backbeat ? -1 : 1;
  }

  return 0;
}

function fitTemplate(rows, dataset, grid)
{
  const stats = {};
  let files = 0;

  for (const row of rows) {
    files += 1;

    const notes = readNotes(path.join(dataset, row.midi_filename));
    const origin = barOrigin(notes);

    for (const note of notes) {
      const lane = LANES.get(note.pitch);

      if (lane === undefined) {
        continue;
      }

      const barPosition = ((((note.beat - origin) % 4) + 4) % 4) / 4;
      const slots = barPosition * grid;
      const slot = Math.round(slots);
      const offsetSixteenths = (slots - slot) * (STEPS / grid);

      if (Math.abs(slots - slot) > MAX_OFFSET) {
        continue;
      }

      const step = (slot * (STEPS / grid)) % STEPS;
      const laneStats = (stats[lane] ??= { velocities: [], steps: Array.from({ length: STEPS }, () => ({ offsets: [], velocities: [] })) });

      laneStats.velocities.push(note.velocity);
      laneStats.steps[step].offsets.push(offsetSixteenths);
      laneStats.steps[step].velocities.push(note.velocity);
    }
  }

  const allOffsets = Object.values(stats).flatMap((laneStats) => laneStats.steps.flatMap((step) => step.offsets));
  const latency = mean(allOffsets);
  const lanes = {};

  for (const [lane, laneStats] of Object.entries(stats)) {
    const laneMean = mean(laneStats.velocities);

    lanes[lane] = {
      offsets: laneStats.steps.map((step) => (step.offsets.length >= MIN_HITS ? round(mean(step.offsets) - latency) : 0)),
      velocity: laneStats.steps.map((step) => (step.velocities.length >= MIN_HITS ? round(mean(step.velocities) / laneMean) : 1)),
      hits: laneStats.steps.map((step) => step.offsets.length),
    };
  }

  return { files, lanes };
}

function mean(values)
{
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

function round(value)
{
  return Math.round(value * 1000) / 1000;
}

function readInfo(dataset)
{
  const [header, ...lines] = fs.readFileSync(path.join(dataset, "info.csv"), "utf8").trim().split("\n");
  const columns = header.split(",");

  return lines.map((line) => Object.fromEntries(line.split(",").map((value, index) => [columns[index], value])));
}

function render(fitted)
{
  const body = Object.entries(fitted).map(([name, fit]) => {
    const lanes = ["kick", "snare", "hat", "perc"].filter((lane) => fit.lanes[lane] !== undefined).map((lane) => [lane, fit.lanes[lane]]).map(([lane, data]) =>
      `      ${lane}: { offsets: [${data.offsets.join(", ")}], velocity: [${data.velocity.join(", ")}] },`
    ).join("\n");

    return `  // ${fit.files} recordings; fewest hits on a used step: ${
      Math.min(...Object.values(fit.lanes).flatMap((data) => data.hits.filter((hits) => hits >= MIN_HITS)))
    }.\n  ${name}: {\n    lanes: {\n${lanes}\n    },\n  },`;
  }).join("\n");

  return `import type { GrooveTemplate } from "../Types/GrooveTemplate";

/**
 * Groove templates fitted from the Groove MIDI Dataset (Magenta, CC-BY-4.0;
 * attribution in THIRD_PARTY_NOTICES.txt) by
 * scripts/content/fit-groove-templates.mjs — regenerate, never edit by hand.
 * Per drum lane class and 16th step of a 4/4 bar: mean timing offset as a
 * fraction of a 16th (positive is late) and velocity relative to the lane's
 * mean. The template-wide mean offset (recording latency) is removed. Steps
 * with fewer than ${MIN_HITS} hits are neutral. Lane order is kick, snare, hat, perc.
 */
export const FITTED_GROOVES = {
${body}
} as const satisfies Record<string, GrooveTemplate>;
`;
}

function main()
{
  const options = parseArguments(process.argv.slice(2));
  const rows = readInfo(options.dataset).filter((row) => row.beat_type === "beat" && row.time_signature === "4-4");
  const fitted = {};

  for (const [name, fit] of Object.entries(FITS)) {
    const selected = rows.filter((row) => fit.styles.includes(row.style.split("/")[0]));

    fitted[name] = fitTemplate(selected, options.dataset, fit.grid);
    process.stdout.write(`[groove] ${name}: ${fitted[name].files} recordings\n`);

    if (options.report) {
      for (const [lane, data] of Object.entries(fitted[name].lanes)) {
        process.stdout.write(`  ${lane.padEnd(5)} ${data.hits.map((hits) => String(hits).padStart(5)).join("")}\n`);
      }
    }
  }

  fs.writeFileSync(options.out, render(fitted));
  process.stdout.write(`[groove] wrote ${path.relative(process.cwd(), options.out)}\n`);
}

main();
