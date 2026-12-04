# sfizz-sys

Builds the NoDAW-maintained **sfizz** sampler library (BSD-2-Clause, upstream
1.2.3 plus [`PATCHES.md`](PATCHES.md)) from `vendor/sfizz` and a small C++ shim
(`native/sfizz_shim.cpp`) that exposes the exported-but-undeclared controls
(freewheeling, pinned quality), the pack diagnostics and exception guards.

- Static linking only: the archives, the C++ runtime and the shim travel
  through `rustc-link-lib`, which propagates to dependants; a shared
  `libsfizz.so` would not (and would have to ship with every installer).
- Unix toolchains (Linux, macOS) for now; the Windows/MSVC layout is not wired
  and fails loudly.
- `crates/dsp` exposes the sampler behind its default `sfizz` feature;
  `crates/dsp-wasm` builds `nodaw-dsp` with `default-features = false`.

## Vendored source

`vendor/sfizz` is NoDAW-maintained source: upstream 1.2.3 is archived, and every
local change is listed in [`PATCHES.md`](PATCHES.md) with the test that holds
it. The shim is C++ so that exceptions escaping sfizz's C API stop
there instead of unwinding into Rust.
