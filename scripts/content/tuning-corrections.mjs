#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { CONTENT_PACKS } from "./catalog/index.mjs";
import { sfzKey } from "./sfz-tuning.mjs";

const MIN_CORRECTION_CENTS = 10;
const [reportPath, contentRoot] = process.argv.slice(2);

if (reportPath === undefined || contentRoot === undefined) {
  throw new Error("usage: tuning-corrections <report.md> <content root>");
}

const measured = new Map();
let current = null;

for (const line of fs.readFileSync(reportPath, "utf8").split("\n")) {
  const heading = /^## (.+)$/u.exec(line);
  const row = /^\| (\d+) \| ([-+0-9.]+) \|/u.exec(line);

  if (heading !== null) {
    current = new Map();
    measured.set(heading[1].trim(), current);
  } else if (row !== null && current !== null) {
    current.set(Number(row[1]), Number(row[2]));
  }
}

const table = {};

for (const pack of CONTENT_PACKS) {
  for (const instrument of pack.instruments ?? []) {
    const keys = measured.get(instrument.id);

    if (keys === undefined) {
      continue;
    }

    const manifest = JSON.parse(fs.readFileSync(path.join(contentRoot, pack.id, "pack.json"), "utf8"));
    const entry = manifest.instruments.find((candidate) => candidate.id === instrument.id);
    const text = fs.readFileSync(path.join(contentRoot, pack.id, entry.path), "utf8");
    const centres = new Set([60, ...[...text.matchAll(/\b(?:pitch_keycenter|key)=(\S+)/gu)].map((match) => sfzKey(match[1])).filter((key) => key !== null)]);
    const corrections = {};

    for (const centre of [...centres].sort((left, right) => left - right)) {
      const cents = keys.get(centre + (instrument.noteOffset ?? 0));

      if (cents !== undefined && Math.abs(cents) >= MIN_CORRECTION_CENTS) {
        corrections[centre] = -Math.round(cents);
      }
    }

    if (Object.keys(corrections).length > 0) {
      table[instrument.id] = corrections;
    }
  }
}

console.log(JSON.stringify(table, null, 2));
