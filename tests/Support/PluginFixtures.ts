import type { PluginCompileSources } from "@/Application/Audio/Interfaces/PluginCompileSources";
import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

export const TONE_PLUGIN: InstalledPlugin = {
  id: "org.nodaw.test.tone",
  name: "Test Tone",
  vendor: "NoDAW tests",
  version: "1.0.0",
  format: "clap",
  file: "/plugins/fixtures.clap",
  kind: "instrument",
};

export const WARM_TONE: ProjectPluginSound = {
  slug: "tone",
  name: "warm",
  pluginId: TONE_PLUGIN.id,
  pluginVersion: "1.0.0",
  origin: { file: null, key: "loud" },
  params: { "1": 0.8 },
  stateSha256: "a".repeat(64),
  description: "",
  articulations: null,
};

export const PLUGIN_SCORE = [
  "song tempo=120 key=C:ionian meter=4/4 swing=0 seed=1 gen=1",
  "form A:2",
  "plugin tone = org.nodaw.test.tone",
  "track lead sound=plugin/tone/warm role=lead",
  'lead A notes "c4:1/4 e4:1/4 g4:1/2"',
  "macro lead.level = sound.param:1 range=0..1 default=0.6",
  "",
].join("\n");

export function pluginSources(overrides: Partial<PluginCompileSources> = {}): PluginCompileSources
{
  return { installed: new Map([[TONE_PLUGIN.id, TONE_PLUGIN]]), sounds: [WARM_TONE], frozen: [], locks: [], ...overrides };
}
