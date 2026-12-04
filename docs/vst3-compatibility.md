# VST3® compatibility

The VST3 backend of `nodaw-plugin-host` against 20 popular free VST3 plugins on
Ubuntu (GNOME, Wayland with XWayland), 8 October 2026. Each plugin is checked
by `crates/plugin-host/examples/vst3_compat/`:

- **Loads:** the helper scans the bundle and loads the plugin.
- **Plays:** four seconds in realtime-paced 256-frame blocks (chords for an
  instrument, a tone with noise bursts through an effect) give finite,
  non-silent output.
- **Offline:** the same in offline mode (`SetOffline`, blocks waited for).
- **Restores:** one parameter moved, the state saved, loaded into a fresh
  instance: every visible automatable parameter comes back, or — where the
  plugin snapped the moved value (a toggle set to 0.73) — the fresh instance
  saves the very same state.

```text
cargo build -p nodaw-plugin-host --release --bins --examples
cargo run -p nodaw-plugin-host --release --example vst3_compat -- <list.txt> <out dir>
```

`list.txt` names one plugin per line, `<absolute path of the .vst3 bundle>[|<plugin name>][|state=<file>]`
(the name picks one plugin of a bundle with many; `state=` loads a NoDAW state blob first). The run writes
`results.json`, `table.md` and the rendered WAVs.

## Result

19 of 20 plugins pass all four checks (95 %).

| Plugin                       | Vendor                         | Kind       | Loads | Plays | Offline | Restores | Notes                                                            |
| ---------------------------- | ------------------------------ | ---------- | ----- | ----- | ------- | -------- | ---------------------------------------------------------------- |
| Surge XT                     | Surge Synth Team               | instrument | ✅    | ✅    | ✅      | ✅       |                                                                  |
| Surge XT Effects             | Surge Synth Team               | effect     | ✅    | ✅    | ✅      | ✅       |                                                                  |
| Dexed                        | Digital Suburban               | instrument | ✅    | ✅    | ✅      | ✅       |                                                                  |
| OB-Xf                        | Surge Synth Team               | instrument | ✅    | ✅    | ✅      | ✅       |                                                                  |
| Odin2                        | TheWaveWarden                  | instrument | ✅    | ✅    | ✅      | ✅       | state identical after reload; Osc1 Octave snapped by the plugin  |
| Monique                      | Surge Synth Team               | instrument | ✅    | ✅    | ✅      | ✅       | state identical after reload; OSC1 KeySync snapped by the plugin |
| TAL-NoiseMaker               | TAL-Togu Audio Line            | instrument | ✅    | ✅    | ✅      | ✅       |                                                                  |
| JC303                        | midilab                        | instrument | ✅    | ✅    | ✅      | ✅       |                                                                  |
| Geonkick                     | Iurie Nistor                   | instrument | ✅    | ✅    | ✅      | ✅       | state loads; no parameter to compare                             |
| Airwindows Consolidated      | Airwindows                     | effect     | ✅    | ✅    | ✅      | ✅       |                                                                  |
| Dragonfly Hall Reverb        | Michael Willis and Rob vd Berg | effect     | ✅    | ✅    | ✅      | ✅       |                                                                  |
| Dragonfly Plate Reverb       | Michael Willis                 | effect     | ✅    | ✅    | ✅      | ✅       |                                                                  |
| ZamComp                      | Damien Zammit                  | effect     | ✅    | ✅    | ✅      | ✅       |                                                                  |
| ZamDelay                     | Damien Zammit                  | effect     | ✅    | ✅    | ✅      | ✅       |                                                                  |
| ZamEQ2                       | Damien Zammit                  | effect     | ✅    | ❌    | ❌      | ✅       | silent or not finite                                             |
| ZamTube                      | Damien Zammit                  | effect     | ✅    | ✅    | ✅      | ✅       |                                                                  |
| ZaMultiCompX2                | Damien Zammit                  | effect     | ✅    | ✅    | ✅      | ✅       |                                                                  |
| Compressor Stereo            | LSP VST3                       | effect     | ✅    | ✅    | ✅      | ✅       |                                                                  |
| Graphic Equalizer x16 Stereo | LSP VST3                       | effect     | ✅    | ✅    | ✅      | ✅       |                                                                  |
| Chorus Stereo                | LSP VST3                       | effect     | ✅    | ✅    | ✅      | ✅       |                                                                  |

**ZamEQ2** outputs NaN with its default parameters in its CLAP build as well
(`examples/render` on `/usr/lib/clap/ZamEQ2.clap`): a plugin bug, not a host
one. Fixed on the way to this table: plugins printing to stdout (OB-Xf broke
the scan's JSON), parameters flushed with an empty block (DPF ignores them),
a state read racing the audio thread, and a state load before
`setupProcessing` (LSP crashed).

## Plugins

| Plugin                                                 | Version            | Where it came from                                                                   | License  |
| ------------------------------------------------------ | ------------------ | ------------------------------------------------------------------------------------ | -------- |
| Surge XT, Surge XT Effects                             | 1.3.4              | github.com/surge-synthesizer/releases-xt (`surge-xt-linux-1.3.4-pluginsonly.tar.gz`) | GPL-3.0  |
| Dexed                                                  | 0.9.8              | github.com/asb2m10/dexed (`dexed-0.9.8-lnx.zip`)                                     | GPL-3.0  |
| OB-Xf                                                  | 1.0.3              | github.com/surge-synthesizer/OB-Xf (`ob-xf-Linux-v1.0.3.zip`)                        | GPL-3.0  |
| Odin 2                                                 | 2.4.1              | github.com/TheWaveWarden/odin2 (`Odin2.4.1Linux.zip`)                                | GPL-3.0  |
| Monique                                                | nightly 2024-08-07 | github.com/surge-synthesizer/monique-monosynth                                       | GPL-3.0  |
| TAL-NoiseMaker                                         | 5.0.6              | tal-software.com (`TAL-NoiseMaker_64_linux.zip`)                                     | freeware |
| JC303                                                  | 0.13.0             | github.com/midilab/jc303                                                             | GPL-3.0  |
| Geonkick                                               | 3.9.0              | github.com/quamplex/geonkick                                                         | GPL-3.0  |
| Airwindows Consolidated                                | 2026-10-04         | github.com/baconpaul/airwin2rack (`DAWPlugin` release)                               | MIT      |
| Dragonfly Hall/Plate Reverb                            | 3.2.10             | Ubuntu package `dragonfly-reverb`                                                    | GPL-3.0  |
| ZamComp, ZamDelay, ZamEQ2, ZamTube, ZaMultiCompX2      | 4.2                | Ubuntu package `zam-plugins`                                                         | GPL-2.0+ |
| LSP Compressor, Graphic Equalizer x16, Chorus (Stereo) | 1.0.22             | Ubuntu package `lsp-plugins`                                                         | LGPL-3.0 |

They were downloaded for the test only (into the gitignored
`reference-runs/vst3-compat/`), never installed system-wide, and are not
shipped with NoDAW. The whole set also scans: all 22 bundles in
`/usr/lib/vst3` (216 plugins, 194 of them in LSP's bundle) scan without a
failure.

## Heavy samplers and Windows plugins

The harness also lists a plugin's keyswitches (`IKeyswitchController`) and
times how long a fresh instance, offline, right after its state loads, takes
to sound: it plays a probe chord (C2–C6) every 100 ms until it first sounds
and until two probes in a row agree within 1 dB (at most 120 s). That is the
sound alone; the app's settle ([plugin-host.md](architecture/plugin-host.md)) also waits for the
helper's file reads and `IProgress` and has its own bounds, so the harness
shows the gap a settle has to close, not the app's exact wait. A line may add `|state=<file>` with a
NoDAW state blob, so a sampler is checked with its library loaded. Run on 12
October 2026 (Ubuntu 26.04, Wine 10.0, a warm page cache except where noted):

| Plugin                      | Format, how           | State                               | Load   | Sounds / steady after state | Loads, plays, offline, restores |
| --------------------------- | --------------------- | ----------------------------------- | ------ | --------------------------- | ------------------------------- |
| sfizz 1.2.3                 | VST3, native          | none (silent until an SFZ is given) | 198 ms | 98 / 199 ms                 | ✅ ✅ ✅ ✅                     |
| sfizz 1.2.3                 | VST3, native          | Salamander Grand (716 MB)           | 398 ms | 216 / 339 ms                | ✅ ✅ ✅ ✅                     |
| sfizz 1.2.3                 | VST3, native          | Blue Basses, fingered (1.1 GB)      | 3.4 s  | 3 010 / 3 116 ms            | ✅ ✅ ✅ ✅                     |
| Dexed 1.0.1 (Windows build) | VST3 through yabridge | default                             | 1.3 s  | 192 / 293 ms                | ✅ ✅ ✅ ✅                     |
| Dexed 1.0.1 (Windows build) | CLAP through yabridge | default                             | 375 ms | 125 / 226 ms                | ✅ ✅ ✅ ✅                     |

- **sfizz** reads an SFZ in the background after its state loads: with the
  1.1 GB bass library the first three seconds of an unsettled export were
  silent. The settle closes that gap. sfizz lists its keyswitches (from
  `sw_label`) through `IKeyswitchController`, but it delivers them to its
  controller with deferred updates that only its editor's timer runs, so a
  headless instance lists none; NoDAW asks the running instance of the track
  first (with its editor open the list is there).
- **yabridge 5.1.1** (the latest release) with **Wine 10.0**: both Windows
  builds of Dexed scan, play in realtime and offline and restore their state.
  The VST3 build's editor opened in the app's helper in 0.16 s (embedded in
  the helper's X11 window; `manual_yabridge_capture_and_probe`, 12 October
  2026); yabridge's own notes say plugin windows ignore mouse clicks with
  Wine 9.22 and later, which its development build fixes, and clicks were not
  checked. Each plugin starts its own
  Wine host process, so loading takes about a second longer than natively.
- **Decent Sampler** (1.36) was not checked: its download page asks for an
  email address, so it is still missing from this table, and so is whether
  it lists keyswitches to hosts. It belongs here once it is checked.

sfizz came from the openSUSE Build Service package `sfizz_1.2.3-0_amd64.deb`
(xUbuntu 24.04, unpacked, not installed), yabridge 5.1.1 from its GitHub
release (installed per user into `~/.local/share/yabridge`), Dexed 1.0.1 from
its GitHub release (`Dexed-1.0.1-win.zip`, copied into the Wine prefix).
None of them ships with NoDAW.

## Windows 11, October 2026

`vst3_compat` on Windows 11 (native builds from each project's GitHub
release; nothing ships with NoDAW):

| Plugin                       | Kind       | Loads | Plays | Offline | Restores | Notes                                                                                                 |
| ---------------------------- | ---------- | ----- | ----- | ------- | -------- | ----------------------------------------------------------------------------------------------------- |
| Geonkick 3.9.0               | instrument | ✅    | ✅    | ✅      | ✅       | saves an empty state at its defaults and refuses it back: the host skips restoring an empty component |
| JC303 0.13.0                 | instrument | ✅    | ✅    | ✅      | ✅       |                                                                                                       |
| plugdata 0.9.3               | instrument | ✅    | —     | —       | ✅       | silent until a patch is loaded (its presets are patches)                                              |
| plugdata-fx 0.9.3            | effect     | ✅    | —     | —       | ✅       | as above                                                                                              |
| ChowMultiTool 1.1.0          | effect     | ✅    | ✅    | ✅      | ✅       |                                                                                                       |
| ZL Equalizer 2 1.4.1         | effect     | ✅    | ✅    | ✅      | ✅       |                                                                                                       |
| ZL Compressor 0.6.1          | effect     | ✅    | ✅    | ✅      | ✅       |                                                                                                       |
| FILT-R 1.3.0                 | effect     | ✅    | ✅    | ✅      | ✅       | about 7 % of a core live                                                                              |
| GATE-12 1.3.3, TIME-12 1.2.3 | effect     | ✅    | ✅    | ✅      | ✅       |                                                                                                       |

OctaSine 0.9.1 (CLAP only) plays and restores in the app. Xfer's OTT 1.3.7
crashed while its scan process exited (its DLL's unload code, after the report
was written), so the scan was taken for a crash; a scan now ends without
running plugin unload code (`end_scan`) and OTT passes all four checks.

VST is a registered trademark of Steinberg Media Technologies GmbH.
