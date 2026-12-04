import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { BUILD_HOSTS, LAME_SOURCE, ONNX_RUNTIME, SA3_SOURCE, WHISPER_SOURCE } from "../catalog/runtimes.mjs";
import { downloadPinned, unpackArchive } from "./source-archive.mjs";

const WHISPER_SHIM = path.join(import.meta.dirname, "..", "..", "..", "crates", "models", "native", "whisper_shim.c");
export const HOST = `${process.platform}-${process.arch}`;
const CMAKE = process.env["CMAKE"] ?? "cmake";
const MSVC_STATIC_RUNTIME = ["-DCMAKE_POLICY_DEFAULT_CMP0091=NEW", "-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded"];
const MACOS_MINIMUM = "14.0";
const MACOS_TARGET = HOST.startsWith("darwin") ? [`-DCMAKE_OSX_DEPLOYMENT_TARGET=${MACOS_MINIMUM}`] : [];
const GGML_CPU_FLAGS = [
  "-DGGML_NATIVE=OFF",
  "-DGGML_AVX=ON",
  "-DGGML_AVX2=ON",
  "-DGGML_FMA=ON",
  "-DGGML_F16C=ON",
  "-DGGML_OPENMP=OFF",
  ...(HOST.startsWith("darwin") ? ["-DGGML_METAL=OFF", "-DGGML_BLAS=OFF", "-DGGML_ACCELERATE=OFF", ...MACOS_TARGET] : []),
];

const LAME_CONFIG = `#ifndef NODAW_LAME_CONFIG_H
#define NODAW_LAME_CONFIG_H
#define STDC_HEADERS 1
#define HAVE_ERRNO_H 1
#define HAVE_FCNTL_H 1
#define HAVE_LIMITS_H 1
#define HAVE_STDINT_H 1
#define HAVE_STRCHR 1
#define HAVE_MEMCPY 1
#define PROTOTYPES 1
#define USE_FAST_LOG 1
#define PACKAGE "lame"
#define LAME_LIBRARY_BUILD
#include <stdint.h>
typedef long double ieee854_float80_t;
typedef double ieee754_float64_t;
typedef float ieee754_float32_t;
#if defined(_MSC_VER)
#pragma warning(disable : 4244 4305)
#endif
#endif
`;

export class RuntimeBuilder
{
  constructor(options)
  {
    this.cache = options.cache;
    fs.mkdirSync(this.cache, { recursive: true });
  }

  static supported()
  {
    return [
      ...(ONNX_RUNTIME[HOST] === undefined ? [] : ["onnxruntime"]),
      ...Object.keys(BUILD_HOSTS).filter((id) => BUILD_HOSTS[id][HOST] !== undefined),
    ];
  }

  prepare(id)
  {
    if (id === "onnxruntime") {
      const release = ONNX_RUNTIME[HOST];
      const root = this.unpacked(release);

      return {
        library: path.join(root, release.member),
        file: release.file,
        licenses: [["onnxruntime-LICENSE.txt", path.join(root, "LICENSE")], ["onnxruntime-ThirdPartyNotices.txt", path.join(root, "ThirdPartyNotices.txt")]],
      };
    }

    if (id === "sa3") {
      const outputs = this.sa3();
      const file = BUILD_HOSTS.sa3[HOST];

      return { library: path.join(outputs, file), file, licenses: [["sa3cpp-LICENSE.txt", path.join(outputs, "LICENSE")], ["ggml-LICENSE.txt", path.join(outputs, "ggml", "LICENSE")]] };
    }

    if (id === "whisper") {
      const outputs = this.whisper();
      const file = BUILD_HOSTS.whisper[HOST];

      return { library: path.join(outputs, file), file, licenses: [["whispercpp-LICENSE.txt", path.join(outputs, "LICENSE")]] };
    }

    if (id === "lame") {
      const outputs = this.lame();

      return { library: path.join(outputs, BUILD_HOSTS.lame[HOST]), file: BUILD_HOSTS.lame[HOST], licenses: [["lame-COPYING.txt", path.join(outputs, "COPYING")]] };
    }

    throw new Error(`unknown runtime ${id}`);
  }

  unpacked(archive)
  {
    const folder = path.join(this.cache, `runtime-archive-${archive.sha256.slice(0, 16)}`);

    if (fs.existsSync(path.join(folder, ".done"))) {
      return path.join(folder, archive.root);
    }

    const file = `${folder}${/\.(zip|nupkg)$/.test(archive.url) ? ".zip" : ".tgz"}`;

    downloadPinned(archive.url, file, archive.sha256);
    fs.rmSync(folder, { recursive: true, force: true });
    fs.mkdirSync(folder, { recursive: true });
    unpackArchive(file, folder);
    fs.writeFileSync(path.join(folder, ".done"), "");

    return path.join(folder, archive.root);
  }

  sa3()
  {
    const checkout = path.join(this.cache, `sa3cpp-${SA3_SOURCE.commit.slice(0, 12)}`);
    const build = path.join(checkout, "build-runtime");
    const name = BUILD_HOSTS.sa3[HOST];

    if (name === undefined) {
      throw new Error(`building sa3.cpp for ${HOST} is not implemented yet`);
    }

    const built = () => (fs.existsSync(build) ? RuntimeBuilder.findFileOrNull(build, name) : null);

    if (built() !== null) {
      return this.sa3Outputs(checkout, built(), name);
    }

    fs.rmSync(checkout, { recursive: true, force: true });
    execFileSync("git", ["clone", "--quiet", SA3_SOURCE.repository, checkout], { stdio: "inherit" });
    execFileSync("git", ["-C", checkout, "checkout", "--quiet", SA3_SOURCE.commit], { stdio: "inherit" });
    execFileSync("git", ["-C", checkout, "submodule", "update", "--init", "--recursive", "--quiet"], { stdio: "inherit" });

    const ggml = execFileSync("git", ["-C", path.join(checkout, "ggml"), "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

    if (ggml !== SA3_SOURCE.ggmlCommit) {
      throw new Error(`sa3.cpp ${SA3_SOURCE.commit} pins ggml ${ggml}, the catalog expects ${SA3_SOURCE.ggmlCommit}`);
    }

    const flags = [
      "-DCMAKE_BUILD_TYPE=Release",
      "-DSA3_BUILD_TOOLS=OFF",
      "-DSA3_BUILD_SAT=OFF",
      "-DBUILD_SHARED_LIBS=OFF",
      "-DCMAKE_POSITION_INDEPENDENT_CODE=ON",
      ...GGML_CPU_FLAGS,
      ...MSVC_STATIC_RUNTIME,
    ];

    execFileSync(CMAKE, ["-S", checkout, "-B", build, ...flags], { stdio: "inherit" });
    execFileSync(CMAKE, ["--build", build, "--config", "Release", "--target", "sa3_shared", "-j", String(os.availableParallelism())], { stdio: "inherit" });

    return this.sa3Outputs(checkout, RuntimeBuilder.findFile(build, name), name);
  }

  sa3Outputs(checkout, library, name)
  {
    const outputs = path.join(this.cache, `sa3cpp-${SA3_SOURCE.commit.slice(0, 12)}-outputs`);

    fs.rmSync(outputs, { recursive: true, force: true });
    fs.mkdirSync(path.join(outputs, "ggml"), { recursive: true });
    fs.copyFileSync(library, path.join(outputs, name));
    fs.copyFileSync(path.join(checkout, "LICENSE"), path.join(outputs, "LICENSE"));
    fs.copyFileSync(path.join(checkout, "ggml", "LICENSE"), path.join(outputs, "ggml", "LICENSE"));

    return outputs;
  }

  whisper()
  {
    const checkout = path.join(this.cache, `whispercpp-${WHISPER_SOURCE.commit.slice(0, 12)}`);
    const build = path.join(checkout, "build-runtime");
    const name = BUILD_HOSTS.whisper[HOST];

    if (name === undefined) {
      throw new Error(`building whisper.cpp for ${HOST} is not implemented yet`);
    }

    const library = path.join(build, name);

    if (!fs.existsSync(library)) {
      fs.rmSync(checkout, { recursive: true, force: true });
      execFileSync("git", ["clone", "--quiet", WHISPER_SOURCE.repository, checkout], { stdio: "inherit" });
      execFileSync("git", ["-C", checkout, "checkout", "--quiet", WHISPER_SOURCE.commit], { stdio: "inherit" });

      const flags = [
        "-DCMAKE_BUILD_TYPE=Release",
        "-DBUILD_SHARED_LIBS=OFF",
        "-DCMAKE_POSITION_INDEPENDENT_CODE=ON",
        "-DWHISPER_BUILD_TESTS=OFF",
        "-DWHISPER_BUILD_EXAMPLES=OFF",
        "-DWHISPER_BUILD_SERVER=OFF",
        "-DGGML_BACKEND_DL=OFF",
        ...GGML_CPU_FLAGS,
        ...MSVC_STATIC_RUNTIME,
      ];

      execFileSync(CMAKE, ["-S", checkout, "-B", build, ...flags], { stdio: "inherit" });
      execFileSync(CMAKE, ["--build", build, "--config", "Release", "--target", "whisper", "-j", String(os.availableParallelism())], { stdio: "inherit" });

      if (HOST === "win32-x64") {
        this.linkWhisperWindows(checkout, build, library);
      } else if (HOST.startsWith("darwin")) {
        this.linkWhisperMacos(checkout, build, library);
      } else {
        this.linkWhisperLinux(checkout, build, library);
      }
    }

    const outputs = path.join(this.cache, `whispercpp-${WHISPER_SOURCE.commit.slice(0, 12)}-outputs`);

    fs.rmSync(outputs, { recursive: true, force: true });
    fs.mkdirSync(outputs, { recursive: true });
    fs.copyFileSync(library, path.join(outputs, name));
    fs.copyFileSync(path.join(checkout, "LICENSE"), path.join(outputs, "LICENSE"));

    return outputs;
  }

  linkWhisperLinux(checkout, build, library)
  {
    const shim = path.join(build, "whisper_shim.o");
    const exports = path.join(build, "nodaw_whisper.map");

    fs.writeFileSync(exports, "{ global: nodaw_whisper_*; local: *; };\n");
    execFileSync("cc", ["-O2", "-fPIC", "-c", WHISPER_SHIM, "-I", path.join(checkout, "include"), "-I", path.join(checkout, "ggml", "include"), "-o", shim], { stdio: "inherit" });
    execFileSync("c++", [
      "-shared",
      "-o",
      library,
      shim,
      "-Wl,--whole-archive",
      path.join(build, "src", "libwhisper.a"),
      "-Wl,--no-whole-archive",
      path.join(build, "ggml", "src", "libggml.a"),
      path.join(build, "ggml", "src", "libggml-cpu.a"),
      path.join(build, "ggml", "src", "libggml-base.a"),
      "-lpthread",
      "-lm",
      `-Wl,--version-script=${exports}`,
      "-static-libstdc++",
      "-static-libgcc",
    ], { stdio: "inherit" });
  }

  linkWhisperMacos(checkout, build, library)
  {
    const shim = path.join(build, "whisper_shim.o");
    const exports = path.join(build, "nodaw_whisper.exports");
    const archive = (name) => RuntimeBuilder.findFile(build, name);

    fs.writeFileSync(exports, "_nodaw_whisper_*\n");
    execFileSync("cc", ["-O2", "-fPIC", `-mmacosx-version-min=${MACOS_MINIMUM}`, "-c", WHISPER_SHIM, "-I", path.join(checkout, "include"), "-I", path.join(checkout, "ggml", "include"), "-o", shim], {
      stdio: "inherit",
    });
    execFileSync("c++", [
      "-dynamiclib",
      `-mmacosx-version-min=${MACOS_MINIMUM}`,
      "-install_name",
      `@rpath/${path.basename(library)}`,
      "-o",
      library,
      shim,
      `-Wl,-force_load,${archive("libwhisper.a")}`,
      archive("libggml.a"),
      archive("libggml-cpu.a"),
      archive("libggml-base.a"),
      `-Wl,-exported_symbols_list,${exports}`,
    ], { stdio: "inherit" });
  }

  lame()
  {
    const name = BUILD_HOSTS.lame[HOST];

    if (name === undefined) {
      throw new Error(`building LAME for ${HOST} is not implemented yet`);
    }

    const outputs = path.join(this.cache, `lame-${LAME_SOURCE.sha256.slice(0, 12)}-outputs`);

    if (fs.existsSync(path.join(outputs, name))) {
      return outputs;
    }

    const source = this.unpacked(LAME_SOURCE);
    const project = path.join(this.cache, `lame-${LAME_SOURCE.sha256.slice(0, 12)}-project`);
    const cmakePath = (file) => file.replaceAll("\\", "/");
    const sources = [
      "VbrTag.c",
      "bitstream.c",
      "encoder.c",
      "fft.c",
      "gain_analysis.c",
      "id3tag.c",
      "lame.c",
      "newmdct.c",
      "presets.c",
      "psymodel.c",
      "quantize.c",
      "quantize_pvt.c",
      "reservoir.c",
      "set_get.c",
      "tables.c",
      "takehiro.c",
      "util.c",
      "vbrquantize.c",
      "version.c",
    ];

    fs.rmSync(project, { recursive: true, force: true });
    fs.mkdirSync(path.join(project, "config"), { recursive: true });
    fs.writeFileSync(path.join(project, "config", "config.h"), LAME_CONFIG);
    fs.writeFileSync(
      path.join(project, "CMakeLists.txt"),
      [
        "cmake_minimum_required(VERSION 3.21)",
        "project(nodaw_lame C)",
        "set(CMAKE_MSVC_RUNTIME_LIBRARY MultiThreaded)",
        `add_library(mp3lame SHARED ${sources.map((file) => `"${cmakePath(path.join(source, "libmp3lame", file))}"`).join(" ")})`,
        `target_include_directories(mp3lame PRIVATE "${cmakePath(path.join(project, "config"))}" "${cmakePath(path.join(source, "include"))}" "${cmakePath(path.join(source, "libmp3lame"))}")`,
        "target_compile_definitions(mp3lame PRIVATE HAVE_CONFIG_H)",
        `set_target_properties(mp3lame PROPERTIES PREFIX "lib" WINDOWS_EXPORT_ALL_SYMBOLS ON)`,
        "if(NOT WIN32)",
        "  target_link_libraries(mp3lame PRIVATE m)",
        "endif()",
        "",
      ].join("\n"),
    );
    execFileSync(CMAKE, ["-S", project, "-B", path.join(project, "build"), "-DCMAKE_BUILD_TYPE=Release", ...MSVC_STATIC_RUNTIME, ...MACOS_TARGET], { stdio: "inherit" });
    execFileSync(CMAKE, ["--build", path.join(project, "build"), "--config", "Release", "-j", String(os.availableParallelism())], { stdio: "inherit" });
    fs.rmSync(outputs, { recursive: true, force: true });
    fs.mkdirSync(outputs, { recursive: true });
    fs.copyFileSync(RuntimeBuilder.findFile(path.join(project, "build"), name), path.join(outputs, name));
    fs.copyFileSync(path.join(source, "COPYING"), path.join(outputs, "COPYING"));

    return outputs;
  }

  linkWhisperWindows(checkout, build, library)
  {
    const project = path.join(build, "nodaw-shim");
    const shimSource = fs.readFileSync(WHISPER_SHIM, "utf8");
    const symbols = [...new Set([...shimSource.matchAll(/^[A-Za-z_][\w\s*]*?\b(nodaw_whisper_\w+)\(/gmu)].map((match) => match[1]))];
    const staticLibrary = (stem) => RuntimeBuilder.findFile(build, `${stem}.lib`).replaceAll("\\", "/");
    const cmakePath = (file) => file.replaceAll("\\", "/");

    fs.rmSync(project, { recursive: true, force: true });
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(path.join(project, "nodaw_whisper.def"), `LIBRARY nodaw_whisper\nEXPORTS\n${symbols.map((symbol) => `    ${symbol}`).join("\n")}\n`);
    fs.writeFileSync(
      path.join(project, "CMakeLists.txt"),
      [
        "cmake_minimum_required(VERSION 3.21)",
        "project(nodaw_whisper C CXX)",
        "set(CMAKE_MSVC_RUNTIME_LIBRARY MultiThreaded)",
        `add_library(nodaw_whisper SHARED "${cmakePath(WHISPER_SHIM)}" nodaw_whisper.def)`,
        `target_include_directories(nodaw_whisper PRIVATE "${cmakePath(path.join(checkout, "include"))}" "${cmakePath(path.join(checkout, "ggml", "include"))}")`,
        `target_link_libraries(nodaw_whisper PRIVATE "${staticLibrary("whisper")}" "${staticLibrary("ggml")}" "${staticLibrary("ggml-cpu")}" "${staticLibrary("ggml-base")}")`,
        "",
      ].join("\n"),
    );
    execFileSync(CMAKE, ["-S", project, "-B", path.join(project, "build")], { stdio: "inherit" });
    execFileSync(CMAKE, ["--build", path.join(project, "build"), "--config", "Release"], { stdio: "inherit" });
    fs.copyFileSync(RuntimeBuilder.findFile(path.join(project, "build"), "nodaw_whisper.dll"), library);
  }

  static findFile(folder, name)
  {
    const found = RuntimeBuilder.findFileOrNull(folder, name);

    if (found === null) {
      throw new Error(`no ${name} under ${folder}`);
    }

    return found;
  }

  static findFileOrNull(folder, name)
  {
    for (const entry of fs.readdirSync(folder, { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && entry.name === name) {
        return path.join(entry.parentPath, entry.name);
      }
    }

    return null;
  }
}
