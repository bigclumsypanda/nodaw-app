import type { PluginPresetInfo, PluginScanReport } from "@/Application/Ports/Interfaces/PluginScanReport";

function preset(pluginId: string, file: string, name: string, description: string | null = null): PluginPresetInfo
{
  return { name, file, key: name.toLowerCase(), pluginIds: [pluginId], features: [], creators: [], description };
}

function scan(input: { readonly path: string; readonly id: string; readonly name: string; readonly vendor: string; readonly presets: readonly PluginPresetInfo[] }): PluginScanReport
{
  return {
    path: input.path,
    plugins: [{ id: input.id, format: "clap", name: input.name, vendor: input.vendor, version: "1.0.0", features: ["instrument", "synthesizer"], kind: "instrument", error: null, params: [] }],
    presets: [...input.presets],
  };
}

export const PIANOTEQ_SCAN = scan({
  path: "/plugins/Pianoteq 8.clap",
  id: "com.modartt.pianoteq8",
  name: "Pianoteq 8 STAGE",
  vendor: "Modartt",
  presets: [
    preset("com.modartt.pianoteq8", "/presets/Pianoteq/Steinway D/NY Steinway D Classical.fxp", "NY Steinway D Classical", "Concert grand, balanced"),
    preset("com.modartt.pianoteq8", "/presets/Pianoteq/Petrof/Grand Ant. Petrof Prelude.fxp", "Grand Ant. Petrof Prelude"),
  ],
});

export const SURGE_SCAN = scan({
  path: "/plugins/Surge XT.clap",
  id: "org.surge-synth-team.surge-xt",
  name: "Surge XT",
  vendor: "Surge Synth Team",
  presets: [
    preset("org.surge-synth-team.surge-xt", "/presets/Surge/Leads/Bright Saw Lead.fxp", "Bright Saw Lead"),
    preset("org.surge-synth-team.surge-xt", "/presets/Surge/Pads/Warm Analog Pad.fxp", "Warm Analog Pad"),
    preset("org.surge-synth-team.surge-xt", "/presets/Surge/Keys/Piano Bell.fxp", "Piano Bell"),
  ],
});

export const TOY_SYNTH_SCAN = scan({
  path: "/plugins/Toy Synth.clap",
  id: "com.example.toy-synth",
  name: "Toy Synth",
  vendor: "Example Audio",
  presets: [preset("com.example.toy-synth", "/presets/Toy/Keys/Grand Piano.toy", "Grand Piano"), preset("com.example.toy-synth", "/presets/Toy/Leads/Saw Lead.toy", "Saw Lead")],
});

export const PRO_EQ_SCAN: PluginScanReport = {
  path: "/plugins/FabFilter Pro-Q 3.clap",
  plugins: [{ id: "com.fabfilter.pro-q.3", format: "clap", name: "Pro-Q 3", vendor: "FabFilter", version: "3.0.0", features: ["audio-effect", "equalizer"], kind: "effect", error: null, params: [] }],
  presets: [preset("com.fabfilter.pro-q.3", "/presets/ProQ/Warm Vocal.ffp", "Warm Vocal"), preset("com.fabfilter.pro-q.3", "/presets/ProQ/Bright Piano.ffp", "Bright Piano")],
};

export const MANY_PADS_SCAN = scan({
  path: "/plugins/Surge XT.clap",
  id: "org.surge-synth-team.surge-xt",
  name: "Surge XT",
  vendor: "Surge Synth Team",
  presets: [
    ...["Glass", "Choir", "Dark Drone", "Warm Strings", "Airy Sweep", "Analog Brass", "Evolving Motion", "Lush Chorus", "Frozen Bells", "Tape Haze", "Shimmer", "Velvet", "Nebula", "Slow Rise"].map((
      name,
    ) => preset("org.surge-synth-team.surge-xt", `/presets/Surge/Pads/${name} Pad.fxp`, `${name} Pad`, `${name.toLowerCase()} pad`)),
    ...[1, 2, 3, 4, 5, 6].map((number) => preset("org.surge-synth-team.surge-xt", `/presets/Surge/Pads/Init Pad ${number}.fxp`, `Init Pad ${number}`)),
  ],
});
