import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class ScorePluginCommandEditor
{
  static setPlugin(score: Score, slug: string, id: string): { score: Score; changed: string[]; error?: string }
  {
    const index = score.plugins.findIndex((plugin) => plugin.slug === slug);
    const plugins = [...score.plugins];

    if (index === -1) {
      plugins.push({ slug, id, line: 0 });
    } else {
      plugins[index] = { ...plugins[index]!, id };
    }

    return { score: { ...score, plugins }, changed: [`plugin:${slug}`] };
  }

  static removePlugin(score: Score, slug: string): { score: Score; changed: string[]; error?: string }
  {
    const used = [...score.tracks, ...score.layers].some((entry) => entry.sound?.startsWith(`plugin/${slug}/`) === true)
      || score.tracks.some((track) => track.chain?.startsWith(`plugin/${slug}/`) === true);

    if (used) {
      return { score, changed: [], error: `Plugin \`${slug}\` is used by a track; change that sound first.` };
    }

    if (!score.plugins.some((plugin) => plugin.slug === slug)) {
      return { score, changed: [], error: `Unknown plugin \`${slug}\`.` };
    }

    return { score: { ...score, plugins: score.plugins.filter((plugin) => plugin.slug !== slug) }, changed: [`plugin:${slug}`] };
  }
}
