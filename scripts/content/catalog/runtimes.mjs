// Microsoft's signed NuGet package of the 1.30.0 release (commit f2c39fe), one archive for every platform.
const ORT_PACKAGE = {
  url: "https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/1.30.0/microsoft.ml.onnxruntime.1.30.0.nupkg",
  sha256: "30df119bd9164eaa187666d93147448fdd4a9a1a3caf83f1505daf7af2d1c5d2",
  root: "",
};

export const ONNX_RUNTIME = {
  "linux-x64": { ...ORT_PACKAGE, member: "runtimes/linux-x64/native/libonnxruntime.so", file: "libonnxruntime.so" },
  "win32-x64": { ...ORT_PACKAGE, member: "runtimes/win-x64/native/onnxruntime.dll", file: "onnxruntime.dll" },
  "darwin-arm64": { ...ORT_PACKAGE, member: "runtimes/osx-arm64/native/libonnxruntime.dylib", file: "libonnxruntime.dylib" },
};

export const SA3_SOURCE = {
  repository: "https://github.com/betweentwomidnights/sa3.cpp.git",
  commit: "3602b87393f439773ea022138530a53a164b333e",
  ggmlCommit: "60f49e09ce67df544831a357b654318ec2722fb0",
};

export const WHISPER_SOURCE = {
  repository: "https://github.com/ggml-org/whisper.cpp.git",
  commit: "927cfce34f31707e17f2bff35c349632fb9e2c3a",
  release: "v1.9.4",
};

// LAME (LGPL-2.0-or-later) is built as its own shared library so it stays replaceable, never linked into NoDAW.
export const LAME_SOURCE = {
  url: "https://deb.debian.org/debian/pool/main/l/lame/lame_3.100.orig.tar.gz",
  sha256: "ddfe36cab873794038ae2c1210557ad34857a4b6bdc515785d1da9e175b1da1e",
  root: "lame-3.100",
};

export const BUILD_HOSTS = {
  sa3: { "linux-x64": "libsa3.so", "win32-x64": "sa3.dll", "darwin-arm64": "libsa3.dylib" },
  whisper: { "linux-x64": "libnodaw_whisper.so", "win32-x64": "nodaw_whisper.dll", "darwin-arm64": "libnodaw_whisper.dylib" },
  lame: { "linux-x64": "libmp3lame.so", "win32-x64": "libmp3lame.dll", "darwin-arm64": "libmp3lame.dylib" },
};

export const UNCHECKED_BUILDS = {
  sa3: ["darwin-arm64"],
  whisper: ["darwin-arm64"],
  lame: ["win32-x64", "darwin-arm64"],
};
