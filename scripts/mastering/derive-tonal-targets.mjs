#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const listFile = path.join(root, "scripts/mastering/reference-tracks.json");
const dataFile = path.join(root, "src/Application/Audio/Config/TonalTargetsData.ts");
const docFile = path.join(root, "docs/architecture/tonal-targets.md");
const profiler = path.join(root, "target/release/examples/tonal_profile");

const CCMIXTER_TAGS = {
  pop: "pop",
  rock: "rock",
  electronic: "electronica",
  hiphop: "hip_hop",
  lofi: "lofi",
  orchestral: "orchestral",
  jazz: "jazz",
  ambient: "ambient",
};
const ARCHIVE_CHIPTUNE = ["m3d059-ein-sof-by-nullsleep", "Uncertainty3", "bitsandbites", "sputnikrecords004", "gt233Auxomaux-Anthology2002-2011", "ER37leftbehind"];
const ARCHIVE_METAL = [
  { identifier: "FreeMetalSongs", file: "AxhomEventHorizonInstrumental.mp3", artist: "David Fau Casquel" },
  { identifier: "FreeMetalSongs", file: "AxhomEvolutionInstrumental.mp3", artist: "David Fau Casquel" },
  { identifier: "metvse2", file: "01HauntedSoldier.mp3", artist: "METVSE Project" },
  { identifier: "metvse2", file: "02EvilInside.mp3", artist: "METVSE Project" },
  { identifier: "gt536Maelstrom-ThePassage", file: "01-Maelstrom-InAPaintedBlackWorld.mp3", artist: "Maelstrom" },
  { identifier: "gt536Maelstrom-ThePassage", file: "02-Maelstrom-IDreamtForABrighterSky.mp3", artist: "Maelstrom" },
  { identifier: "gt102Edgecrusher-Fall", file: "Fall.mp3", artist: "Edgecrusher" },
  { identifier: "gt102Edgecrusher-Fall", file: "RealMonster.mp3", artist: "Edgecrusher" },
  { identifier: "OMR002", file: "01_-_From_Hell.mp3", artist: "Balthasar", title: "From Hell" },
  { identifier: "OMR005", file: "02_-_The_Ghost_Pirates.mp3", artist: "Balthasar", title: "The Ghost Pirates" },
  { identifier: "a-794", file: "02 Psychedelic Investigation.mp3", artist: "Illegal Ones" },
];
const TRACKS_PER_PROFILE = 8;
const NOT_A_MIX = /\b(pack|kit|samples?|loops?|stems?|vocals?|a ?cappella|acapella)\b|\btrack$/iu;
const ALLOWED_LICENCE = /creativecommons\.org\/(licenses\/by\/|licenses\/by-sa\/|publicdomain\/|licenses\/publicdomain)/u;
const MAX_TOLERANCE_DB = 6;
const MIN_TOLERANCE_DB = 1.5;

function get(url, { json = true, referer = null } = {})
{
  return new Promise((resolve, reject) => {
    const headers = { "User-Agent": "nodaw-tonal-targets", ...(referer === null ? {} : { Referer: referer }) };
    const request = https.get(url, { maxHeaderSize: 1 << 24, headers }, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        resolve(get(new URL(response.headers.location, url).toString(), { json, referer }));

        return;
      }

      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`${url}: HTTP ${response.statusCode}`));

        return;
      }

      const chunks = [];

      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const body = Buffer.concat(chunks);

        resolve(json ? JSON.parse(body.toString("utf8")) : body);
      });
    });

    request.on("error", reject);
    request.setTimeout(180_000, () => request.destroy(new Error(`${url}: timed out`)));
  });
}

async function discover()
{
  const tracks = [];
  const picked = new Set();

  for (const [profile, tag] of Object.entries(CCMIXTER_TAGS)) {
    const uploads = await get(`https://ccmixter.org/api/query?f=json&tags=${tag}&lic=by&limit=80&sort=rank`);
    const users = new Set();

    for (const upload of uploads) {
      const file = (upload.files ?? []).find((candidate) => String(candidate.download_url ?? "").endsWith(".mp3"));
      const licence = String(upload.license_url ?? "");

      if (file === undefined || NOT_A_MIX.test(upload.upload_name) || !ALLOWED_LICENCE.test(licence) || users.has(upload.user_name) || picked.has(file.download_url)) {
        continue;
      }

      users.add(upload.user_name);
      picked.add(file.download_url);
      tracks.push({
        profile,
        title: upload.upload_name,
        artist: upload.user_real_name || upload.user_name,
        page: upload.file_page_url,
        url: file.download_url,
        licence: upload.license_name,
        licenceUrl: licence,
        sha256: null,
      });

      if (users.size === TRACKS_PER_PROFILE) {
        break;
      }
    }
  }

  for (const identifier of ARCHIVE_CHIPTUNE) {
    const item = await get(`https://archive.org/metadata/${identifier}`);
    const licence = String(item.metadata?.licenseurl ?? "");
    const encodings = (item.files ?? []).filter((file) => /mp3$/iu.test(file.name) && /MP3/u.test(file.format ?? "")).sort((left, right) =>
      Number(/VBR/u.test(right.format)) - Number(/VBR/u.test(left.format))
    );
    const mp3s = [...new Map(encodings.map((file) => [file.title ?? file.name, file])).values()].slice(0, 2);

    if (!ALLOWED_LICENCE.test(licence)) {
      throw new Error(`${identifier}: license ${licence} is not CC-BY or public domain`);
    }

    for (const file of mp3s) {
      tracks.push(archiveTrack("game-chiptune", identifier, item, file, file.creator ?? item.metadata?.creator ?? item.metadata?.title ?? identifier));
    }
  }

  for (const pick of ARCHIVE_METAL) {
    const item = await get(`https://archive.org/metadata/${pick.identifier}`);
    const file = (item.files ?? []).find((candidate) => candidate.name === pick.file);

    if (file === undefined || !ALLOWED_LICENCE.test(String(item.metadata?.licenseurl ?? ""))) {
      throw new Error(`${pick.identifier}: ${pick.file} is missing or not CC-BY or public domain`);
    }

    tracks.push({ ...archiveTrack("metal", pick.identifier, item, file, pick.artist), ...(pick.title === undefined ? {} : { title: pick.title }) });
  }

  fs.writeFileSync(listFile, `${JSON.stringify(tracks, null, 2)}\n`);
  console.log(`[tonal] ${tracks.length} reference tracks written to ${path.relative(root, listFile)}`);
}

function archiveTrack(profile, identifier, item, file, artist)
{
  const licence = String(item.metadata?.licenseurl ?? "");

  return {
    profile,
    title: file.title ?? path.basename(file.name, path.extname(file.name)),
    artist,
    page: `https://archive.org/details/${identifier}`,
    url: `https://archive.org/download/${identifier}/${encodeURIComponent(file.name)}`,
    licence: licence.includes("publicdomain") ? "Public domain" : `CC ${licence.split("/licenses/")[1]?.replace(/\/$/u, "").replace("/", " ").toUpperCase()}`,
    licenceUrl: licence,
    sha256: null,
  };
}

async function download(track, cache)
{
  const file = path.join(cache, `${crypto.createHash("sha1").update(track.url).digest("hex")}.mp3`);

  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, await get(track.url, { json: false, referer: track.page }));
  }

  const hash = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

  if (track.sha256 !== null && track.sha256 !== hash) {
    throw new Error(`${track.title}: sha256 ${hash} does not match the pinned ${track.sha256}`);
  }

  track.sha256 = hash;

  return file;
}

function measure(mp3)
{
  const wav = `${mp3}.wav`;

  if (!fs.existsSync(wav)) {
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", mp3, "-ac", "2", "-ar", "48000", "-c:a", "pcm_f32le", wav]);
  }

  const profile = JSON.parse(execFileSync(profiler, [wav], { encoding: "utf8" }));

  fs.rmSync(wav);

  return profile;
}

function median(values)
{
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function quantile(values, fraction)
{
  const sorted = [...values].sort((left, right) => left - right);
  const position = (sorted.length - 1) * fraction;
  const low = Math.floor(position);

  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (position - low);
}

const round = (value) => Math.round(value * 10) / 10;

function aggregate(profiles)
{
  const bands = profiles[0].bandsDb.length;
  const medians = Array.from({ length: bands }, (_, band) => median(profiles.map((profile) => profile.bandsDb[band])));
  const smooth = medians.map((_, band) => {
    const neighbours = medians.slice(Math.max(0, band - 1), band + 2);

    return neighbours.reduce((sum, value) => sum + value, 0) / neighbours.length;
  });
  const tolerance = Array.from({ length: bands }, (_, band) => {
    const values = profiles.map((profile) => profile.bandsDb[band]);

    return Math.min(MAX_TOLERANCE_DB, Math.max(MIN_TOLERANCE_DB, (quantile(values, 0.75) - quantile(values, 0.25)) / 2));
  });

  return {
    bandsDb: smooth.map(round),
    toleranceDb: tolerance.map(round),
    crestDb: round(median(profiles.map((profile) => profile.crestDb))),
    width: Math.round(median(profiles.map((profile) => profile.width)) * 100) / 100,
    tracks: profiles.length,
  };
}

function writeData(targets)
{
  const entries = Object.entries(targets).map(([profile, target]) =>
    `  ${/^[a-z]+$/u.test(profile) ? profile : JSON.stringify(profile)}: {\n    bandsDb: [${target.bandsDb.join(", ")}],\n    toleranceDb: [${
      target.toleranceDb.join(", ")
    }],\n    crestDb: ${target.crestDb},\n    width: ${target.width},\n    tracks: ${target.tracks},\n  },`
  );
  const text = `import type { TonalTarget } from "@/Application/Audio/Interfaces/TonalTarget";

/**
 * Genre tonal-balance targets, generated by
 * \`scripts/mastering/derive-tonal-targets.mjs\` from the CC-BY and
 * public-domain recordings listed in \`docs/architecture/tonal-targets.md\`; regenerate,
 * do not edit. Per ISO 1/3-octave band (\`THIRD_OCTAVE_HZ\`): the median band
 * energy relative to integrated loudness over each recording's loudest 20 s,
 * smoothed over three bands, and half the interquartile range as tolerance.
 */
export const TONAL_TARGETS: Readonly<Record<string, TonalTarget>> = {
${entries.join("\n")}
};
`;

  fs.writeFileSync(dataFile, text);
}

function writeDoc(tracks, targets)
{
  const lines = [
    "# Tonal-balance targets",
    "",
    "The automatic master moves a song's long-term spectrum toward the target of its profile (`master profile=`). The targets are NoDAW's own data, derived by `scripts/mastering/derive-tonal-targets.mjs` from the recordings below. No audio is committed; the list pins every file's sha256 (`scripts/mastering/reference-tracks.json`).",
    "",
    "Method: each file is decoded to 48 kHz, its loudest 20 s are measured in ISO 1/3-octave bands relative to their integrated loudness (`crates/dsp/src/analysis/tonal.rs`), and each profile takes the median per band (smoothed over three bands) with half the interquartile range as tolerance. `neutral` is the median over every track. Sources are MP3, which roll off at the top, so the master judges the bands from 40 Hz to 10 kHz only (`TONE_JUDGED_HZ`). Licenses were read from each source's metadata at discovery time.",
    "",
    "Limitations: ccMixter and netlabel releases are independent productions, not chart masters; the curves describe how openly licensed music in each genre is balanced. Replace or extend the list and rerun the script to refine them.",
    "",
    "`metal`: ccMixter holds almost no metal, so its recordings are picked by hand (`ARCHIVE_METAL` in the script) from netlabel and artist releases on the Internet Archive whose license comes from the rights holder, at most two per release.",
    "",
  ];

  for (const profile of Object.keys(targets)) {
    const listed = profile === "neutral" ? [] : tracks.filter((track) => track.profile === profile);

    lines.push(`## ${profile} (${targets[profile].tracks} tracks)`, "");

    if (listed.length === 0) {
      lines.push("Median over every track of the other profiles.", "");

      continue;
    }

    for (const track of listed) {
      lines.push(`- [${track.title}](${track.page}) by ${track.artist}, ${track.licence} (${track.licenceUrl})`);
    }

    lines.push("");
  }

  fs.writeFileSync(docFile, lines.join("\n"));
}

async function derive(cache)
{
  const tracks = JSON.parse(fs.readFileSync(listFile, "utf8"));

  fs.mkdirSync(cache, { recursive: true });
  execFileSync("cargo", ["build", "--release", "-q", "-p", "nodaw-dsp", "--example", "tonal_profile"], { cwd: root, stdio: "inherit" });

  const measured = [];

  for (const track of tracks) {
    process.stdout.write(`[tonal] ${track.profile}: ${track.title}\n`);
    measured.push({ track, profile: measure(await download(track, cache)) });
  }

  fs.writeFileSync(listFile, `${JSON.stringify(tracks, null, 2)}\n`);

  const profiles = [...new Set(tracks.map((track) => track.profile))];
  const targets = { neutral: aggregate(measured.map((entry) => entry.profile)) };

  for (const profile of profiles) {
    targets[profile] = aggregate(measured.filter((entry) => entry.track.profile === profile).map((entry) => entry.profile));
  }

  writeData(targets);
  writeDoc(tracks, targets);
  console.log(`[tonal] ${Object.keys(targets).length} targets from ${measured.length} recordings`);
}

const args = process.argv.slice(2);

if (args.includes("--discover")) {
  await discover();
} else {
  const cacheIndex = args.indexOf("--cache");

  await derive(cacheIndex === -1 ? path.join(os.homedir(), ".cache/nodaw/tonal") : path.resolve(args[cacheIndex + 1]));
}
