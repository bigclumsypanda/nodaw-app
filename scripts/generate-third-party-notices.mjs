import { execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "..");
const outputPath = path.join(root, "THIRD_PARTY_NOTICES.txt");
const MAX_NOTICE_BYTES = 100 * 1024;

function readTextCapped(filePath)
{
  const content = fs.readFileSync(filePath, "utf8");
  return content.length > MAX_NOTICE_BYTES ? `${content.slice(0, MAX_NOTICE_BYTES)}\n[…truncated…]` : content;
}

function findLicenseFile(directory)
{
  if (!fs.existsSync(directory)) {
    return null;
  }
  const match = fs.readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isFile() && /^(LICENSE|LICENCE|COPYING|NOTICE)/iu.test(entry.name)).map((entry) => entry.name).sort()[0];
  return match === undefined ? null : path.join(directory, match);
}

function collectNpmPackages()
{
  // A fixed command through the shell: Windows starts the pnpm.cmd shim no other way.
  const raw = execSync("pnpm licenses list --prod --json", { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const groups = Object.values(JSON.parse(raw)).flat();
  const packages = new Map();
  for (const entry of groups) {
    entry.versions.forEach((version, index) => {
      const key = `${entry.name}@${version}`;
      if (packages.has(key)) {
        return;
      }
      const directory = entry.paths[index];
      let author = entry.author;
      try {
        const manifest = JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8"));
        author = typeof manifest.author === "string" ? manifest.author : manifest.author?.name ?? author;
      } catch {
      }
      packages.set(key, {
        name: entry.name,
        version,
        license: entry.license ?? "unknown",
        author: author ?? "unknown",
        homepage: entry.homepage,
        directory,
      });
    });
  }
  return [...packages.values()].sort((left, right) => left.name.localeCompare(right.name));
}

function parseCargoLock()
{
  const lockPath = path.join(root, "Cargo.lock");

  if (!fs.existsSync(lockPath)) {
    throw new Error(`missing Cargo.lock at ${lockPath}; run cargo metadata from the workspace root`);
  }

  const lock = fs.readFileSync(lockPath, "utf8");
  const packages = [];
  for (const block of lock.split("[[package]]")) {
    const name = /^name = "([^"]+)"/mu.exec(block)?.[1];
    const version = /^version = "([^"]+)"/mu.exec(block)?.[1];
    const source = /^source = "([^"]+)"/mu.exec(block)?.[1];
    if (name !== undefined && version !== undefined && source?.startsWith("registry+") === true) {
      packages.push({ name, version });
    }
  }
  return packages.sort((left, right) => left.name.localeCompare(right.name) || left.version.localeCompare(right.version));
}

function cargoRegistryRoots()
{
  const cargoHome = process.env.CARGO_HOME ?? path.join(os.homedir(), ".cargo");
  const sources = path.join(cargoHome, "registry", "src");
  if (!fs.existsSync(sources)) {
    return [];
  }
  return fs.readdirSync(sources).map((entry) => path.join(sources, entry));
}

function collectCargoPackages()
{
  const roots = cargoRegistryRoots();
  return parseCargoLock().map(({ name, version }) => {
    const directory = roots.map((registry) => path.join(registry, `${name}-${version}`)).find((candidate) => fs.existsSync(candidate));
    let license = "unknown";
    let repository;
    let licenseFile;
    if (directory !== undefined) {
      const manifest = fs.readFileSync(path.join(directory, "Cargo.toml"), "utf8");
      license = /^license\s*=\s*"([^"]+)"/mu.exec(manifest)?.[1] ?? license;
      repository = /^repository\s*=\s*"([^"]+)"/mu.exec(manifest)?.[1];
      const file = /^license-file\s*=\s*"([^"]+)"/mu.exec(manifest)?.[1];
      licenseFile = file === undefined ? undefined : path.join(directory, file);
    }
    return { name, version, license, author: "unknown", homepage: repository, directory, licenseFile };
  });
}

function noticeFor(pkg)
{
  if (pkg.licenseFile !== undefined && fs.existsSync(pkg.licenseFile)) {
    return readTextCapped(pkg.licenseFile);
  }
  const bundled = pkg.directory === undefined ? null : findLicenseFile(pkg.directory);
  if (bundled !== null) {
    return readTextCapped(bundled);
  }
  const pointer = pkg.homepage ?? (pkg.directory === undefined ? `https://crates.io/crates/${pkg.name}/${pkg.version}` : "the package homepage");
  return `License text is not shipped inside the package directory. See ${pointer} for the ${pkg.license} terms.`;
}

function inventoryRow(pkg)
{
  return `${pkg.name} ${pkg.version} — ${pkg.license}`;
}

function buildNotices(packages)
{
  const groups = new Map();
  for (const pkg of packages) {
    const text = noticeFor(pkg);
    const digest = crypto.createHash("sha256").update(text).digest("hex");
    const group = groups.get(digest) ?? { owners: [], text };
    group.owners.push(pkg);
    groups.set(digest, group);
  }
  return [...groups.values()].sort((left, right) => left.owners[0].name.localeCompare(right.owners[0].name));
}

function renderSection(title, packages)
{
  const lines = [`${title}`, `${"=".repeat(title.length)}`, ""];
  lines.push("Inventory (name, version, license):", "");
  for (const pkg of packages) {
    lines.push(`- ${inventoryRow(pkg)}`);
  }
  lines.push("", "Notices:", "");
  for (const group of buildNotices(packages)) {
    lines.push(`Applies to: ${group.owners.map((pkg) => `${pkg.name} ${pkg.version}`).join(", ")}`);
    lines.push("---");
    lines.push(group.text.trimEnd());
    lines.push("---", "");
  }
  return lines.join("\n");
}

function renderDataSourcesSection()
{
  const title = "Third-party data sources";
  const lines = [`${title}`, `${"=".repeat(title.length)}`, ""];
  lines.push(
    "Services the application queries at runtime. They are not bundled, and the",
    "app remains fully functional without them.",
    "",
    "- models.dev — https://models.dev (catalog: https://models.dev/api.json) — MIT",
    "  Public, community-maintained model catalog. NoDAW reads it through the",
    "  native HTTP transport to fill display name, reasoning, context window,",
    "  maximum output and input modalities for models that are not covered by",
    "  the bundled Pi catalog. The request is an anonymous GET sent without any",
    "  API key, credential or provider header, and the service is only ever",
    "  contacted to match a model-catalog entry; when it is unreachable the",
    "  bundled catalog is used unchanged. See the project at",
    "  https://github.com/anomalyco/models.dev for its MIT license and data.",
    "",
  );
  return lines.join("\n");
}

const npmPackages = collectNpmPackages();
const cargoPackages = collectCargoPackages();

function renderVendoredSamplerSection()
{
  const title = "Vendored source: sfizz sampler";
  const lines = [`${title}`, `${"=".repeat(title.length)}`, ""];
  lines.push(
    "sfizz 1.2.3 (BSD-2-Clause) is vendored under crates/sfizz-sys/vendor/sfizz",
    "as NoDAW-maintained source (local changes in crates/sfizz-sys/PATCHES.md)",
    "and compiled into the native binary by crates/sfizz-sys. Its bundled",
    "third-party components keep their own licenses:",
    "",
    "- sfizz — BSD-2-Clause",
    "- abseil-cpp — Apache-2.0",
    "- atomic_queue — MIT",
    "- cxxopts — MIT",
    "- filesystem (gulrak) — MIT",
    "- fmidi — BSL-1.0",
    "- jsl — BSL-1.0",
    "- simde — MIT",
    "- st_audiofile — BSD-2-Clause, bundling dr_libs (Unlicense or MIT-0),",
    "  stb_vorbis (MIT or public domain), WavPack (BSD-3-Clause) and libaiff",
    "  (BSD 3-clause)",
    "- threadpool — Zlib",
    "- kiss_fft — BSD-3-Clause",
    "- pugixml — MIT",
    "- spline — BSD-3-Clause",
    "- tunings — MIT",
    "- cpuid — BSD-3-Clause",
    "- hiir (Laurent de Soras) — WTFPL v2, which places no conditions on use",
    "  or redistribution:",
    "",
    "    DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE, Version 2, December 2004.",
    "    Copyright (C) 2004 Sam Hocevar. Everyone is permitted to copy and",
    "    distribute verbatim or modified copies of this license document, and",
    "    changing it is allowed as long as the name is changed.",
    "    TERMS AND CONDITIONS FOR COPYING, DISTRIBUTION AND MODIFICATION",
    "    0. You just DO WHAT THE FUCK YOU WANT TO.",
    "",
    "- cephes (Stephen Moshier; chbevl.c and i0.c only, the Kaiser-window",
    "  Bessel function) — BSD-3-Clause through the torch-cephes wrapper,",
    "  Copyright (c) 2013, Julien Cornebise, with the author's written grant",
    '  (25 October 2013): "BSD license is fine, modification is OK." The full',
    "  text and the grant are in crates/sfizz-sys/vendor/sfizz/external/cephes/LICENSE.txt.",
    "",
    "Full texts ship in crates/sfizz-sys/vendor/sfizz/LICENSE and the LICENSE",
    "files of the components above.",
    "",
  );
  return lines.join("\n");
}

function renderMp3EncoderSection()
{
  return [
    "Runtime MP3 encoder: LAME",
    "=========================",
    "",
    "LAME 3.100 — LGPL-2.0-or-later. NoDAW uses a separately installed or",
    "distributed, replaceable shared library through the official C API.",
    "No LAME code is statically linked. NODAW_LAME_LIBRARY can select a",
    "replacement library by absolute path. Unmodified upstream source:",
    "https://downloads.sourceforge.net/project/lame/lame/3.100/lame-3.100.tar.gz",
    "Project: https://lame.sourceforge.io/",
    "When distributing the shared library, provide its corresponding source",
    "and preserve its notices. The license follows:",
    "",
    fs.readFileSync(path.join(root, "src-tauri/assets/licenses/LAME-LGPL-2.0.txt"), "utf8").replaceAll("\t", "        ").split("\n").map((line) => line.trimEnd()).join("\n"),
    "",
  ].join("\n");
}

function renderBundledAssetsSection()
{
  const title = "Bundled assets";
  const lines = [`${title}`, `${"=".repeat(title.length)}`, ""];
  lines.push(
    "- Noto Sans Regular (src-tauri/assets/fonts/NotoSans-Regular.ttf) —",
    "  SIL Open Font License 1.1; the license text ships next to the font",
    "  (src-tauri/assets/fonts/OFL.txt). Used only for internal listen strips.",
    "",
    "- Groove MIDI Dataset (magenta.tensorflow.org/datasets/groove) — Creative",
    "  Commons Attribution 4.0 International (CC-BY-4.0), by Jon Gillick, Adam",
    "  Roberts, Jesse Engel, Mohammad Norouzi and David Bamman (Google Magenta).",
    "  NoDAW ships only per-step timing and velocity averages fitted from it",
    "  (src/Domain/Music/Expansion/Config/GrooveFitData.ts, made by",
    "  scripts/content/fit-groove-templates.mjs), not the recordings themselves.",
    "  License: https://creativecommons.org/licenses/by/4.0/",
    "",
  );
  return lines.join("\n");
}

function renderGitDependencySection()
{
  const title = "Vendored dependencies";
  const lines = [`${title}`, `${"=".repeat(title.length)}`, ""];
  lines.push(
    "- mi-plaits-dsp-rs (github.com/sourcebox/mi-plaits-dsp-rs) — MIT. Vendored in",
    "  vendor/mi-plaits-dsp at revision effe9864bb67d23aaf5724722ac1ce165d4e7c9f with",
    "  a thread-local random state (see vendor/mi-plaits-dsp/NODAW.txt); provides the",
    "  Plaits macro-oscillator engines (crates/dsp/src/plaits).",
    "  Copyright (c) 2022 Oliver Rockstedt (Rust port).",
    "  Ported from Mutable Instruments Plaits, Copyright (c) 2016 Emilie Gillet.",
    "  Both are covered by the MIT permission notice that follows.",
    "",
    "- RustySynth (github.com/sinshu/rustysynth) — MIT. Vendored in vendor/rustysynth",
    "  (version 1.3.7) with SoundFont modulators, a clamped filter Q and libm math",
    "  (see vendor/rustysynth/NODAW.txt); plays the General MIDI SoundFont tier",
    "  (crates/dsp/src/soundfont).",
    "  Copyright (C) 2021 Nobuaki Tanaka (MeltySynth), (C) 2022 Nobuaki Tanaka",
    "  (RustySynth). Covered by the same MIT permission notice that follows.",
    "",
    "- Airwindows (github.com/airwindows/airwindows) via Airwin Consolidated",
    "  (github.com/baconpaul/airwin2rack) — MIT. Thirteen algorithms (ToTape9, Tube2,",
    "  Galactic3, FireAmp, Cabs2, Verbity2, kCathedral5, kPlate140, GrindAmp, LeadAmp,",
    "  BassAmp, Vibrato, Channel9) are vendored as C++ in",
    "  crates/fx-sys/vendor/airwin2rack at airwin2rack revision",
    "  9b871163678d26bde17c7d258b14d37187f942a3, unchanged (see NODAW.txt), and",
    "  compiled into the native binary as the `airwindows` effect kind, reverb",
    "  spaces, instrument chains and master glue.",
    "  Copyright (c) 2018 Chris Johnson (Airwindows algorithms).",
    "  Copyright 2019-2026, Paul Walker (Airwin Consolidated adaptation).",
    "  Both are covered by the same MIT permission notice that follows.",
    "",
    "- CloudSeed reverb core by Ghost Note Audio (github.com/GhostNoteAudio/CloudSeedCore)",
    "  — MIT. Vendored as C++ in crates/fx-sys/vendor/cloudseed at revision",
    "  deb21ded9eb7dad9b3ff94ce1ba96a963716594e with deterministic modulation seeds and",
    "  48 kHz buffer sizes (see NODAW.txt); plays the CloudSeed reverb spaces",
    " . NoDAW is not a Ghost Note Audio product.",
    "  Copyright (c) 2024 Ghost Note Engineering Ltd.",
    "  Covered by the same MIT permission notice that follows.",
    "",
    "- Mutable Instruments Rings, Elements, Clouds and stmlib (github.com/pichenettes/eurorack,",
    "  github.com/pichenettes/stmlib) — MIT (the STM32 projects). The resonator part of",
    "  Rings (rings/dsp, rings/resources), the Elements voice (elements/dsp,",
    "  elements/resources), the Clouds granular processor (clouds/dsp, clouds/resources)",
    "  and the stmlib DSP helpers they use are vendored as C++ in",
    "  crates/fx-sys/vendor/eurorack at eurorack revision",
    "  08460a69a7e1f7a81c5a2abcc7189c9a6b7208d4 and stmlib revision",
    "  e3bd7c9cc00e4364166f9905c0509b6ffd0535ec, with a thread-local random state (see",
    "  NODAW.txt); compiled into the native binary as the `rings` and `elements`",
    "  instrument kinds and the `granular` effect kind.",
    '  "Mutable Instruments" is a registered trademark; NoDAW is not a',
    "  Mutable Instruments product.",
    "  Copyright 2012-2015 Emilie Gillet.",
    "  Covered by the same MIT permission notice that follows.",
    "",
    "- Signalsmith Stretch (github.com/Signalsmith-Audio/signalsmith-stretch) and",
    "  Signalsmith Linear (github.com/Signalsmith-Audio/linear) — MIT. Vendored as",
    "  C++ in crates/fx-sys/vendor/signalsmith-stretch at release 1.4.0 (revision",
    "  a670068d9aeb64913331d5cc29337b19a457a7df) with Linear 0.6.4 (revision",
    "  de55e6a50ffcf6f8f43f649692d94691c7025151), unchanged (see NODAW.txt); warps",
    "  and transposes take stems played as audio clips in songs.",
    "  Copyright (c) 2022 Geraint Luff / Signalsmith Audio Ltd.",
    "  Copyright (c) 2025 Signalsmith Audio.",
    "  Covered by the same MIT permission notice that follows.",
    "",
    "- Faust libraries (github.com/grame-cncm/faustlibraries, revision",
    "  f1d729e82ff51db9a4c9ecd300c90234448f56e1, shipped with Faust 2.88.0): DSP",
    "  compiled to Rust at development time (crates/dsp/src/faust_gen); no",
    "  Faust compiler or library ships. JPverb (reverbs.lib) by Julian Parker, bug",
    "  fixes and interface changes by Till Bovermann — MIT, covered by the MIT",
    "  permission notice that follows; plays the `chorus-hall` reverb space.",
    "  lowpassLadder4 (vaeffects.lib) by Dario Sanfilippo — MIT, same notice; the",
    "  ladder filter mode of the VA voice. Filter sections from filters.lib,",
    "  Copyright (C) 2003-2019 Julius O. Smith III — STK 4.3 license, reproduced",
    "  below.",
    "",
    "- NeuralAmpModelerCore (github.com/sdatkinson/NeuralAmpModelerCore) — MIT. The",
    "  `.nam` model format, weight order and model DSP (WaveNet, LSTM, ConvNet, Linear,",
    "  fast tanh) and the official plugin's level calibration are ported to Rust in",
    "  crates/dsp/src/amp and checked against Core revision",
    "  0b3d3c97b0859a3a8c92a8628c4dd89a25eb5842; plays the `amp` effect kind.",
    "  Copyright (c) 2023 Steven Atkinson.",
    "  Covered by the same MIT permission notice that follows.",
    "",
    "- ZzFX (github.com/KilledByAPixel/ZzFX) — MIT. Hand-ported to Rust in",
    "  crates/dsp/src/zzfx; provides the 20-parameter one-shot SFX",
    "  generator behind the `zzfx` instrument kind.",
    "  Copyright (c) 2019 Frank Force.",
    "  Covered by the same MIT permission notice that follows.",
    "",
    "Permission is hereby granted, free of charge, to any person obtaining a copy",
    'of this software and associated documentation files (the "Software"), to deal',
    "in the Software without restriction, including without limitation the rights",
    "to use, copy, modify, merge, publish, distribute, sublicense, and/or sell",
    "copies of the Software, and to permit persons to whom the Software is",
    "furnished to do so, subject to the following conditions:",
    "",
    "The above copyright notice and this permission notice shall be included in",
    "all copies or substantial portions of the Software.",
    "",
    'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR',
    "IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,",
    "FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE",
    "AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER",
    "LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,",
    "OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN",
    "THE SOFTWARE.",
    "",
    "STK 4.3 license (Faust filters.lib sections by Julius O. Smith III):",
    "",
    "The Synthesis ToolKit in C++ (STK)",
    "Copyright (c) 1995--2017 Perry R. Cook and Gary P. Scavone",
    "",
    "Permission is hereby granted, free of charge, to any person obtaining",
    "a copy of this software and associated documentation files (the",
    '"Software"), to deal in the Software without restriction, including',
    "without limitation the rights to use, copy, modify, merge, publish,",
    "distribute, sublicense, and/or sell copies of the Software, and to",
    "permit persons to whom the Software is furnished to do so, subject to",
    "the following conditions:",
    "",
    "The above copyright notice and this permission notice shall be",
    "included in all copies or substantial portions of the Software.",
    "",
    "Any person wishing to distribute modifications to the Software is",
    "asked to send the modifications to the original developer so that they",
    "can be incorporated into the canonical version.  This is, however, not",
    "a binding provision of this license.",
    "",
    'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,',
    "EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF",
    "MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.",
    "IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY",
    "CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,",
    "TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE",
    "SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.",
    "",
  );
  return lines.join("\n");
}

const header = [
  "NoDAW — Third-Party Notices",
  "=============================",
  "",
  "This file lists third-party software bundled with the NoDAW application",
  "and the third-party data sources it reads at runtime, and reproduces the",
  "license notices that must accompany distribution. The NoDAW application",
  "itself is governed by LICENSE.txt; the licenses below apply only to their",
  "respective third-party packages or data sources.",
  "",
  "Scope: pnpm production dependencies plus every crate linked into the",
  "native binary (Cargo.lock). Development-only tooling is not shipped and",
  "is intentionally excluded. Regenerate with `pnpm notices` and commit",
  "the result whenever a runtime dependency changes.",
  "",
];

fs.writeFileSync(
  outputPath,
  `${header.join("\n")}${renderSection("JavaScript / TypeScript runtime", npmPackages)}\n${
    renderSection("Rust runtime", cargoPackages)
  }\n${renderDataSourcesSection()}\n${renderVendoredSamplerSection()}\n${renderMp3EncoderSection()}\n${renderBundledAssetsSection()}\n${renderGitDependencySection()}`,
  "utf8",
);

console.log(`Wrote ${path.relative(root, outputPath)} (${npmPackages.length} npm, ${cargoPackages.length} cargo packages)`);
