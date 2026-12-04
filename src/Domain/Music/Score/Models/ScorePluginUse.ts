import type { Score } from "../Types/ScoreAst";

export class ScorePluginUse
{
  static references(score: Pick<Score, "tracks" | "layers" | "effects">): string[]
  {
    const tracks = score.tracks.flatMap((track) => [track.sound, track.chain ?? ""]);
    const layers = score.layers.map((layer) => layer.sound ?? "");
    const slots = score.effects.flatMap((chain) => chain.slots.filter((slot) => slot.kind === "plugin" && slot.arg !== null).map((slot) => `plugin/${slot.arg ?? ""}`));

    return [...tracks, ...layers, ...slots].filter((reference) => reference.startsWith("plugin/"));
  }

  static pluginIds(score: Pick<Score, "tracks" | "layers" | "effects" | "plugins">): string[]
  {
    const references = ScorePluginUse.references(score);

    return score.plugins.filter((plugin) => references.some((reference) => reference.startsWith(`plugin/${plugin.slug}/`))).map((plugin) => plugin.id);
  }
}
