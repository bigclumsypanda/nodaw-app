import { FX_LIMITS } from "@/Domain/Music/Score/Config/FxKinds";
import type { ClipLine, FxChainDef, LayerDef, Score, TrackDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreEditResult } from "../Interfaces/ScoreEditResult";

export class ScoreTrackDuplicator
{
  static duplicate(score: Score, track: string, copy: string): ScoreEditResult
  {
    const source = score.tracks.find((candidate) => candidate.name === track);

    if (source === undefined) {
      return { score, changed: [], error: `Unknown track \`${track}\`; get_song lists the tracks.` };
    }

    const taken = ScoreTrackDuplicator.names(score);

    if (taken.has(copy)) {
      return { score, changed: [], error: `\`${copy}\` already names a track or layer; pick another name for the copy.` };
    }

    const renames = ScoreTrackDuplicator.renames(score, track, copy, taken);
    const effects = score.effects.filter((chain) => renames.has(chain.target)).map((chain): FxChainDef => ({ ...chain, target: ScoreTrackDuplicator.renamed(renames, chain.target), line: 0 }));

    if (score.effects.length + effects.length > FX_LIMITS.maxChains) {
      return { score, changed: [], error: `A song holds at most ${FX_LIMITS.maxChains} effect chains; the copy would add ${effects.length} more.` };
    }

    const duplicated: Score = {
      ...score,
      tracks: ScoreTrackDuplicator.afterSource(score.tracks, source, { ...source, name: copy, line: 0 }),
      layers: ScoreTrackDuplicator.copiedLayers(score.layers, track, renames),
      clips: [...score.clips, ...score.clips.filter((clip) => renames.has(clip.track)).map((clip) => ScoreTrackDuplicator.copiedClip(clip, renames))],
      macros: [...score.macros, ...score.macros.filter((macro) => renames.has(macro.track)).map((macro) => ({ ...macro, track: ScoreTrackDuplicator.renamed(renames, macro.track), line: 0 }))],
      mix: [...score.mix, ...score.mix.filter((entry) => renames.has(entry.track)).map((entry) => ({ ...entry, track: ScoreTrackDuplicator.renamed(renames, entry.track) }))],
      automation: [...score.automation, ...score.automation.filter((lane) => renames.has(lane.track)).map((lane) => ({ ...lane, track: ScoreTrackDuplicator.renamed(renames, lane.track), line: 0 }))],
      effects: [...score.effects, ...effects],
    };

    return { score: duplicated, changed: [`track@${copy}`] };
  }

  static copyName(score: Score, track: string): string
  {
    const taken = ScoreTrackDuplicator.names(score);
    const base = track.replace(/-\d+$/, "");

    for (let index = 2;; index++) {
      const candidate = `${base}-${index}`;

      if (!taken.has(candidate)) {
        return candidate;
      }
    }
  }

  private static names(score: Score): Set<string>
  {
    return new Set([...score.tracks.map((candidate) => candidate.name), ...score.layers.map((layer) => layer.name)]);
  }

  private static renames(score: Score, track: string, copy: string, taken: ReadonlySet<string>): Map<string, string>
  {
    const renames = new Map([[track, copy]]);
    const used = new Set([...taken, copy]);

    for (const layer of score.layers.filter((candidate) => candidate.parent === track)) {
      const wanted = layer.name.startsWith(`${track}/`) ? `${copy}${layer.name.slice(track.length)}` : `${copy}/${layer.name.split("/").pop() ?? layer.name}`;
      const name = ScoreTrackDuplicator.free(wanted, used);

      used.add(name);
      renames.set(layer.name, name);
    }

    return renames;
  }

  private static free(wanted: string, used: ReadonlySet<string>): string
  {
    if (!used.has(wanted)) {
      return wanted;
    }

    for (let index = 2;; index++) {
      const candidate = `${wanted}-${index}`;

      if (!used.has(candidate)) {
        return candidate;
      }
    }
  }

  private static renamed(renames: ReadonlyMap<string, string>, name: string): string
  {
    return renames.get(name) ?? name;
  }

  private static afterSource(tracks: readonly TrackDef[], source: TrackDef, copy: TrackDef): TrackDef[]
  {
    const index = tracks.indexOf(source);

    return [...tracks.slice(0, index + 1), copy, ...tracks.slice(index + 1)];
  }

  private static copiedLayers(layers: readonly LayerDef[], track: string, renames: ReadonlyMap<string, string>): LayerDef[]
  {
    const own = layers.filter((layer) => layer.parent === track);
    const last = own.at(-1);

    if (last === undefined) {
      return [...layers];
    }

    const copies = own.map((layer) => ({ ...layer, name: ScoreTrackDuplicator.renamed(renames, layer.name), parent: ScoreTrackDuplicator.renamed(renames, layer.parent), line: 0 }));
    const index = layers.indexOf(last);

    return [...layers.slice(0, index + 1), ...copies, ...layers.slice(index + 1)];
  }

  private static copiedClip(clip: ClipLine, renames: ReadonlyMap<string, string>): ClipLine
  {
    return { ...clip, track: ScoreTrackDuplicator.renamed(renames, clip.track), refTarget: ScoreTrackDuplicator.copiedRef(clip.refTarget, renames), line: 0 };
  }

  private static copiedRef(refTarget: string | null, renames: ReadonlyMap<string, string>): string | null
  {
    const at = refTarget?.indexOf("@") ?? -1;

    if (refTarget === null || at === -1) {
      return refTarget;
    }

    const track = refTarget.slice(0, at);
    const renamed = renames.get(track);

    return renamed === undefined ? refTarget : `${renamed}${refTarget.slice(at)}`;
  }
}
