#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const targetDir = process.env.CARGO_TARGET_DIR ?? path.join(root, "target", "wasm-parity");
const wasmEnv = { ...process.env, CARGO_TARGET_DIR: targetDir };
const cargoEnv = { ...process.env, CARGO_TARGET_DIR: `${targetDir}-native` };
const PROFILE = "parity";
const NATIVE_EXAMPLES = ["parity_checksum", "fixture_plan", "fixture_soundfont"];

function build(args, env)
{
  return new Promise((resolve, reject) => {
    const child = spawn("cargo", args, { cwd: root, env, stdio: ["ignore", "inherit", "inherit"] });

    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`cargo ${args.join(" ")} failed (${code})`))));
  });
}
const frames = Number(process.env.WASM_PARITY_FRAMES ?? 480_000);
const blocks = (process.env.WASM_PARITY_BLOCKS ?? "1,64,512,1024,4096").split(",").map(Number);

console.log(`[wasm-parity] building nodaw-dsp-wasm (wasm32-unknown-unknown) and the native examples…`);
await Promise.all([
  build(["build", "-p", "nodaw-dsp-wasm", "--profile", PROFILE, "--target", "wasm32-unknown-unknown"], wasmEnv),
  build(["build", "-p", "nodaw-dsp", "--profile", PROFILE, ...NATIVE_EXAMPLES.flatMap((example) => ["--example", example])], cargoEnv),
]);

const wasmPath = path.join(targetDir, "wasm32-unknown-unknown", PROFILE, "nodaw_dsp_wasm.wasm");
const native = JSON.parse(execFileSync("cargo", ["run", "-p", "nodaw-dsp", "--profile", PROFILE, "--quiet", "--example", "parity_checksum", "--", String(frames), ...blocks.map(String)], {
  cwd: root,
  env: cargoEnv,
  encoding: "utf8",
}));

const bytes = fs.readFileSync(wasmPath);
const started = process.hrtime.bigint();
const { instance } = await WebAssembly.instantiate(bytes, {});
const instantiateMs = Number(process.hrtime.bigint() - started) / 1e6;
const wasmPlanVersion = Number(instance.exports.plan_version());
let failed = false;

if (wasmPlanVersion !== native.planVersion) {
  console.error(`[wasm-parity] plan version mismatch: wasm ${wasmPlanVersion}, native ${native.planVersion}`);
  failed = true;
}

const rows = [];

for (const block of blocks) {
  const wasmChecksum = BigInt.asUintN(64, instance.exports.render_checksum(block, frames)).toString(16).padStart(16, "0");
  const nativeChecksum = native.checksums[String(block)];
  const match = wasmChecksum === nativeChecksum;

  rows.push({ block, frames, native: nativeChecksum, wasm: wasmChecksum, match });

  if (!match) {
    failed = true;
  }
}

console.log(JSON.stringify({ wasmBytes: bytes.length, instantiateMs: Math.round(instantiateMs * 100) / 100, rows }, null, 2));

const planJson = execFileSync("cargo", ["run", "-p", "nodaw-dsp", "--profile", PROFILE, "--quiet", "--example", "fixture_plan"], { cwd: root, env: cargoEnv, encoding: "utf8" }).trim();
const encoder = new TextEncoder();

function writeBytes(text)
{
  const bytes = encoder.encode(text);
  const pointer = instance.exports.engine_alloc(bytes.length);

  new Uint8Array(instance.exports.memory.buffer, pointer, bytes.length).set(bytes);

  return { pointer, length: bytes.length };
}

function readError()
{
  const pointer = instance.exports.engine_last_error_ptr();
  const length = instance.exports.engine_last_error_len();
  const bytes = new Uint8Array(instance.exports.memory.buffer, pointer, length).slice();

  return new TextDecoder().decode(bytes);
}

function check(condition, message)
{
  if (!condition) {
    console.error(`[wasm-parity] engine ABI FAILED: ${message}`);
    failed = true;
  }
}

const soundFont = execFileSync("cargo", ["run", "-p", "nodaw-dsp", "--profile", PROFILE, "--quiet", "--example", "fixture_soundfont"], { cwd: root, env: cargoEnv });

function registerFile(exportName, path, data, ...extra)
{
  const pathBytes = encoder.encode(path);
  const pathPointer = instance.exports.engine_alloc(pathBytes.length);
  const dataPointer = instance.exports.engine_alloc(data.length);

  new Uint8Array(instance.exports.memory.buffer, pathPointer, pathBytes.length).set(pathBytes);
  new Uint8Array(instance.exports.memory.buffer, dataPointer, data.length).set(data);

  const result = instance.exports[exportName](pathPointer, pathBytes.length, dataPointer, data.length, ...extra);

  instance.exports.engine_free(pathPointer, pathBytes.length);
  instance.exports.engine_free(dataPointer, data.length);

  return result;
}

const registered = registerFile("engine_register_soundfont", "fixture/tone.sf2", soundFont);

check(registered === 0, `engine_register_soundfont returned ${registered}: ${readError()}`);
check(registerFile("engine_register_soundfont", "fixture/broken.sf2", encoder.encode("RIFF")) !== 0, "engine_register_soundfont accepted a broken bank");

const capture = fs.readFileSync(path.join(root, "crates", "dsp", "tests", "fixtures", "nam", "core-wavenet.nam"));
const ampResult = registerFile("engine_register_amp", "@abi/amp.nam", capture);

check(ampResult === 0, `engine_register_amp returned ${ampResult}: ${readError()}`);
check(registerFile("engine_register_amp", "@abi/broken.nam", encoder.encode("{}")) !== 0 && readError().length > 0, "engine_register_amp accepted a broken capture");

function floatWav(samples)
{
  const bytes = new Uint8Array(44 + samples.length * 4);
  const view = new DataView(bytes.buffer);
  const ascii = (offset, text) => [...text].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));

  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 4, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 48_000, true);
  view.setUint32(28, 48_000 * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 32, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 4, true);
  samples.forEach((sample, index) => view.setFloat32(44 + index * 4, sample, true));
  return bytes;
}

const impulse = Array.from({ length: 600 }, (_, index) => Math.cos(index * 0.3) * Math.exp(-index / 80));
const cabResult = registerFile("engine_register_cab", "@abi/cab.wav", floatWav(impulse), 1);

check(cabResult === 0, `engine_register_cab returned ${cabResult}: ${readError()}`);
check(registerFile("engine_register_cab", "@abi/silent.wav", floatWav(new Array(64).fill(0)), 1) !== 0, "engine_register_cab accepted a silent IR");

const planBytes = writeBytes(planJson);
const loadResult = instance.exports.engine_load_plan(planBytes.pointer, planBytes.length);

instance.exports.engine_free(planBytes.pointer, planBytes.length);
check(loadResult === 0, `engine_load_plan returned ${loadResult}: ${readError()}`);

const outPointer = instance.exports.engine_alloc(512 * 2 * 4);
let renderedPeak = 0;

for (let block = 0; block < 8; block += 1) {
  const renderResult = instance.exports.engine_render(outPointer, 512);

  check(renderResult === 0, `engine_render returned ${renderResult}: ${readError()}`);

  const samples = new Float32Array(instance.exports.memory.buffer, outPointer, 512 * 2);

  for (const sample of samples) {
    check(Number.isFinite(sample), "engine_render produced a non-finite sample");
    renderedPeak = Math.max(renderedPeak, Math.abs(sample));
  }
}

check(renderedPeak > 0.01, `engine rendered silence (peak ${renderedPeak})`);

const diffBytes = writeBytes(JSON.stringify({ kind: "setTrackParams", id: "pad", gainDb: -24, pan: null, mute: null, solo: null }));
const diffResult = instance.exports.engine_apply_diff(diffBytes.pointer, diffBytes.length);

instance.exports.engine_free(diffBytes.pointer, diffBytes.length);
check(diffResult === 0, `engine_apply_diff returned ${diffResult}: ${readError()}`);
check(instance.exports.engine_render(outPointer, 512) === 0, "render after diff failed");

const swapBytes = writeBytes(JSON.stringify({ kind: "replacePlan", plan: JSON.parse(planJson) }));
const swapResult = instance.exports.engine_apply_diff(swapBytes.pointer, swapBytes.length);

instance.exports.engine_free(swapBytes.pointer, swapBytes.length);
check(swapResult === 0, `replacePlan diff returned ${swapResult}: ${readError()}`);
check(instance.exports.engine_render(outPointer, 512) === 0, "render after swap failed");

instance.exports.engine_seek(480_000, 0);
check(instance.exports.engine_frame_lo() === 480_000 && instance.exports.engine_frame_hi() === 0, "engine_seek did not move the frame counter");

const metersLength = instance.exports.engine_meters_len();
check(metersLength > 0, "engine_meters_len is zero");

instance.exports.engine_free(outPointer, 512 * 2 * 4);

console.log(JSON.stringify({ engineAbi: { planBytes: planJson.length, renderedPeak: Math.round(renderedPeak * 1000) / 1000, meters: metersLength } }));

if (failed) {
  console.error("[wasm-parity] FAILED");
  process.exit(1);
}

console.log(`[wasm-parity] OK: ${rows.length} block plans bit-identical (${bytes.length} bytes) + engine ABI`);
