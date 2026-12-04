#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = path.join(root, "crates", "dsp", "faust");
const outputDir = path.join(root, "crates", "dsp", "src", "faust_gen");
const manifest = JSON.parse(fs.readFileSync(path.join(sourceDir, "manifest.json"), "utf8"));
const checkOnly = process.argv.includes("--check");
const faust = process.env.FAUST ?? "faust";
const allowed = new Set(manifest.licences.allowed);
const LGPL_EXCEPTION = "LicenseRef-LGPL-2.1-or-later-with-Faust-exception";

const MATH = {
  abs: "fabsf",
  acos: "acosf",
  asin: "asinf",
  atan: "atanf",
  atan2: "atan2f",
  ceil: "ceilf",
  cos: "cosf",
  cosh: "coshf",
  exp: "expf",
  exp2: "exp2f",
  floor: "floorf",
  log: "logf",
  log10: "log10f",
  log2: "log2f",
  powf: "powf",
  round: "roundf",
  sin: "sinf",
  sinh: "sinhf",
  sqrt: "sqrtf",
  tan: "tanf",
  tanh: "tanhf",
};

const EXACT = new Set(["min", "max"]);

const FORBIDDEN = [
  [/\bVec\s*</u, "heap allocation (Vec)"],
  [/\bBox\s*</u, "heap allocation (Box)"],
  [/\bvec!/u, "heap allocation (vec!)"],
  [/\bString\b/u, "heap allocation (String)"],
  [/\bformat!/u, "heap allocation (format!)"],
  [/\bstd::/u, "std path (locks, globals or float intrinsics)"],
  [/\balloc::/u, "heap allocation (alloc)"],
  [/\bstatic\s+mut\b/u, "mutable global state"],
  [/\b(Cell|RefCell|OnceLock|LazyLock|Atomic[A-Za-z0-9]*)\b/u, "shared mutable state"],
  [/\bunsafe\b/u, "unsafe code"],
  [/\bextern\b/u, "FFI"],
  [/\bRwLock\b|\bMutex\b/u, "locks"],
  [/\bf(32|64)::[a-z_]+\s*\(/u, "float intrinsic outside libm"],
  [/\.(sin|cos|tan|exp|ln|log10|log2|powf|powi|sqrt|floor|ceil|round|abs|tanh|mul_add)\s*\(/u, "float method intrinsic"],
  // Faust `-ftz 2` emits `-x.to_bits()`, which Rust parses as integer negation of the bits; `-ftz 1` is exact.
  [/\(-[A-Za-z_][A-Za-z0-9_]*\.to_bits\(\)/u, "negated to_bits (Faust -ftz 2 precedence bug)"],
];

function main()
{
  verifyCompiler();

  const libraries = libraryDir();
  const catalogue = LibraryCatalogue.read(libraries);
  const guarded = catalogue.writeGuarded();
  const files = new Map();

  try {
    for (const probe of manifest.probes) {
      files.set(`${probe.name}.rs`, generate(probe, catalogue, guarded));
    }
  } finally {
    fs.rmSync(guarded, { recursive: true, force: true });
  }

  files.set("mod.rs", moduleFile());

  if (checkOnly) {
    compare(files);

    return;
  }

  fs.mkdirSync(outputDir, { recursive: true });

  for (const [name, text] of files) {
    fs.writeFileSync(path.join(outputDir, name), text);
  }

  console.log(`[faust] wrote ${[...files.keys()].join(", ")} to ${path.relative(root, outputDir)}`);
}

function verifyCompiler()
{
  const version = execFileSync(faust, ["--version"], { encoding: "utf8" });

  if (!version.includes(`FAUST Version ${manifest.faust.version}`)) {
    fail(`expected FAUST Version ${manifest.faust.version} (${manifest.faust.source}), found: ${version.split("\n")[0]}`);
  }
}

function libraryDir()
{
  const configured = process.env.FAUST_LIBRARIES;
  const resolved = configured ?? path.resolve(path.dirname(fs.realpathSync(whichFaust())), "..", "..", "libraries");

  if (!fs.existsSync(path.join(resolved, "stdfaust.lib"))) {
    fail(`no Faust libraries at ${resolved}; set FAUST_LIBRARIES to the release's libraries/ folder`);
  }

  return resolved;
}

function whichFaust()
{
  if (faust.includes(path.sep)) {
    return faust;
  }

  return execFileSync("which", [faust], { encoding: "utf8" }).trim();
}

class LibraryCatalogue
{
  constructor(directory, files, aliases)
  {
    this.directory = directory;
    this.files = files;
    this.aliases = aliases;
  }

  static read(directory)
  {
    const files = new Map();

    for (const name of fs.readdirSync(directory).filter((entry) => entry.endsWith(".lib")).sort()) {
      files.set(name, LibraryCatalogue.parse(fs.readFileSync(path.join(directory, name), "utf8")));
    }

    const aliases = new Map();

    for (const match of files.get("stdfaust.lib").text.matchAll(/^([a-z]+)\s*=\s*library\("([a-z0-9_]+\.lib)"\)/gmu)) {
      aliases.set(match[1], match[2]);
    }

    return new LibraryCatalogue(directory, files, aliases);
  }

  static parse(text)
  {
    const declared = new Map();

    for (const match of text.matchAll(/^declare\s+([A-Za-z_][A-Za-z0-9_]*)\s+licen[cs]e\s+"([^"]*)"/gmu)) {
      declared.set(match[1], match[2]);
    }

    const fileLicence = LibraryCatalogue.fileLicence(text);
    const definitions = new Set();

    for (const match of text.matchAll(/^([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(|=)(?!=)(.*)$/gmu)) {
      const isAlias = /^\s*(library|component|environment)\b/u.test(match[2]) || /=\s*(library|component)\(/u.test(match[0]);

      if (match[1] !== "declare" && match[1] !== "import" && !isAlias) {
        definitions.add(match[1]);
      }
    }

    return { text, declared, fileLicence, definitions };
  }

  static fileLicence(text)
  {
    const marker = manifest.licences.fileMarkers[LGPL_EXCEPTION].replace(/\s+/gu, " ");

    if (text.replace(/\s+/gu, " ").includes(marker)) {
      return LGPL_EXCEPTION;
    }

    const declared = text.match(/^declare\s+licen[cs]e\s+"([^"]*)"/mu);

    return declared === null ? null : declared[1];
  }

  licenceOf(library, name)
  {
    const file = this.files.get(library);

    if (file === undefined) {
      return null;
    }

    return file.declared.get(name) ?? file.fileLicence;
  }

  writeGuarded()
  {
    const guarded = fs.mkdtempSync(path.join(os.tmpdir(), "nodaw-faust-"));

    for (const [name, file] of this.files) {
      let text = file.text;

      for (const definition of file.definitions) {
        const licence = file.declared.get(definition) ?? file.fileLicence;

        if (licence === null || !allowed.has(licence)) {
          text = text.replace(new RegExp(`^${definition}(?=\\s*[(=])`, "gmu"), `${definition}__not_licensed_for_nodaw`);
        }
      }

      fs.writeFileSync(path.join(guarded, name), text);
    }

    return guarded;
  }

  hash(library)
  {
    return crypto.createHash("sha256").update(this.files.get(library).text).digest("hex");
  }
}

function generate(probe, catalogue, guarded)
{
  const source = path.join(sourceDir, `${probe.name}.dsp`);
  const dsp = fs.readFileSync(source, "utf8");

  checkImports(probe, dsp);

  let code;

  try {
    code = execFileSync(faust, [...manifest.faust.flags, "-cn", probe.struct, "-I", guarded, source], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    fail(`${probe.name}: Faust refused the source against the licence-guarded libraries:\n${error.stderr ?? error.message}`);
  }

  const reached = checkLicences(probe, code, catalogue);

  checkDirectCalls(probe, dsp, catalogue, reached);

  code = routeMath(probe, stripLockComments(code));
  checkContract(probe, code);
  checkFields(probe, code);

  return probeFile(probe, code, reached, catalogue);
}

function checkImports(probe, dsp)
{
  const imports = [...dsp.matchAll(/\b(import|library|component)\s*\(\s*"([^"]+)"/gu)].map((match) => match[2]);

  for (const imported of imports) {
    if (imported !== "stdfaust.lib") {
      fail(`${probe.name}: imports ${imported}; probes import stdfaust.lib only`);
    }
  }
}

function checkLicences(probe, code, catalogue)
{
  const listed = new Map(probe.functions.map((entry) => [`${entry.library}/${entry.call.split(".")[1]}`, entry]));

  for (const entry of probe.functions) {
    const [alias, name] = entry.call.split(".");
    const library = catalogue.aliases.get(alias);

    if (library !== entry.library) {
      fail(`${probe.name}: ${entry.call} lives in ${library ?? "no library"}, not ${entry.library}`);
    }

    const licence = catalogue.licenceOf(library, name);

    if (licence !== entry.licence || !allowed.has(licence)) {
      fail(`${probe.name}: ${entry.call} is licensed ${licence ?? "nowhere"}; the manifest says ${entry.licence}`);
    }
  }

  const reached = new Map();

  for (const match of code.matchAll(/m\.declare\("([a-z0-9_]+\.lib)\/([A-Za-z0-9_]+):licen[cs]e", r"([^"]*)"\)/gu)) {
    const key = `${match[1]}/${match[2]}`;

    if (!allowed.has(match[3])) {
      fail(`${probe.name}: reaches ${key} licensed ${match[3]}`);
    }

    if (!listed.has(key)) {
      fail(`${probe.name}: reaches ${key} (${match[3]}), which the manifest does not list`);
    }

    reached.set(key, match[3]);
  }

  return reached;
}

function checkDirectCalls(probe, dsp, catalogue, reached)
{
  const source = dsp.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/\/\/.*$/gmu, "");
  const calls = new Set([...source.matchAll(/\b([a-z]{2})\.([A-Za-z_][A-Za-z0-9_]*)\b/gu)].filter((match) => catalogue.aliases.has(match[1])).map((match) => `${match[1]}.${match[2]}`));
  const listed = new Set(probe.functions.map((entry) => entry.call));

  for (const call of calls) {
    if (!listed.has(call)) {
      const [alias, name] = call.split(".");

      fail(`${probe.name}: calls ${call} (${catalogue.licenceOf(catalogue.aliases.get(alias), name) ?? "no license"}), which the manifest does not list`);
    }
  }

  for (const entry of probe.functions) {
    const key = `${entry.library}/${entry.call.split(".")[1]}`;

    if (!calls.has(entry.call) && !reached.has(key)) {
      fail(`${probe.name}: the manifest lists ${entry.call}, which the source neither calls nor reaches`);
    }
  }
}

function stripLockComments(code)
{
  return code.replace(/^\s*\/\/ Obtaining locks on 0 static var\(s\)\n/gmu, "");
}

function routeMath(probe, code)
{
  return code.replace(/\bF32::([a-z_0-9]+)\s*\(/gu, (call, name) => {
    if (EXACT.has(name)) {
      return call;
    }

    const target = MATH[name];

    if (target === undefined) {
      fail(`${probe.name}: no libm route for F32::${name}`);
    }

    return `libm::${target}(`;
  });
}

function checkContract(probe, code)
{
  const body = code.replace(/^\/\*[\s\S]*?\*\//u, "");

  for (const [pattern, reason] of FORBIDDEN) {
    const match = body.match(pattern);

    if (match !== null) {
      fail(`${probe.name}: generated code breaks the engine contract (${reason}): ${match[0]}`);
    }
  }

  if (!/pub fn compute\(/u.test(body) || !/pub fn instance_clear\(/u.test(body)) {
    fail(`${probe.name}: unexpected generated API (compute/instance_clear missing)`);
  }
}

// Plain scalar/array fields only, so an all-zero struct is a valid value.
function checkFields(probe, code)
{
  const struct = code.match(new RegExp(`pub struct ${probe.struct} \\{([\\s\\S]*?)\\n\\}`, "u"));

  if (struct === null) {
    fail(`${probe.name}: struct ${probe.struct} not found`);
  }

  for (const line of struct[1].split("\n").map((entry) => entry.trim()).filter(Boolean)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*:\s*(F32|FaustFloat|i32|\[(F32|i32);\s*\d+\]),$/u.test(line)) {
      fail(`${probe.name}: field "${line}" is not a plain f32/i32 scalar or array`);
    }
  }
}

function probeFile(probe, code, reached, catalogue)
{
  const libraries = [...new Set([...code.matchAll(/m\.declare\("([a-z0-9_]+\.lib)\/name"/gu)].map((match) => match[1]))].sort();
  const header = [
    `// @generated by scripts/generate-faust.mjs from crates/dsp/faust/${probe.name}.dsp — do not edit.`,
    `// Faust ${manifest.faust.version} (${manifest.faust.libraries}), flags: ${manifest.faust.flags.join(" ")}.`,
    "// Libraries (sha256):",
    ...libraries.map((library) => `//   ${library} ${catalogue.hash(library)}`),
    "// Licensed functions reached:",
    ...[...reached].sort().map(([key, licence]) => `//   ${key}: ${licence}`),
    "",
    "use crate::faust::{FaustFloat, Meta, ParamIndex, UI, F32};",
    "",
  ];

  return `${header.join("\n")}\n${code.trim()}\n\n${paramsModule(probe, code)}`;
}

function paramsModule(probe, code)
{
  const params = [...code.matchAll(/add_[a-z_]+\("([A-Za-z0-9_]+)", ParamIndex\((\d+)\)/gu)];
  const lines = params.map((match) => `\tpub const ${screamingSnake(match[1])}: ParamIndex = ParamIndex(${match[2]});`);

  return `/// Parameter indices of \`${probe.struct}\` by control label.\npub mod params {\n\tuse crate::faust::ParamIndex;\n\n${lines.join("\n")}\n}\n`;
}

function screamingSnake(label)
{
  return label.replace(/([a-z0-9])([A-Z])/gu, "$1_$2").toUpperCase();
}

function moduleFile()
{
  const lines = [
    "// @generated by scripts/generate-faust.mjs — do not edit.",
    "//! Faust DSP compiled to Rust. Sources and the license manifest:",
    "//! `crates/dsp/faust/`; the runtime types live in `crate::faust`.",
    "",
  ];

  for (const probe of manifest.probes) {
    lines.push(`pub mod ${probe.name};`);
  }

  lines.push("");

  for (const probe of manifest.probes) {
    lines.push(`// SAFETY: the generator checked that every field is an f32/i32 scalar or array.`, `unsafe impl crate::faust::Zeroed for ${probe.name}::${probe.struct} {}`);
  }

  return `${lines.join("\n")}\n`;
}

function compare(files)
{
  let stale = false;

  for (const [name, text] of files) {
    const target = path.join(outputDir, name);
    const committed = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;

    if (committed !== text) {
      console.error(`[faust] ${path.relative(root, target)} is stale`);
      stale = true;
    }
  }

  if (stale) {
    process.exit(1);
  }

  console.log("[faust] generated files are current");
}

function fail(message)
{
  console.error(`[faust] ${message}`);
  process.exit(1);
}

main();
