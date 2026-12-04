import type { AutoMixTrackContext } from "../Interfaces/AutoMixTrackContext";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { SidechainEdge } from "../Interfaces/SidechainEdge";
import type { TrackPlan } from "../Types/TrackPlan";

export class SidechainCycles
{
  static breakCycles(tracks: TrackPlan[], contexts: ReadonlyMap<string, AutoMixTrackContext>, warnings: RenderPlanWarning[]): void
  {
    for (let cycle = SidechainCycles.cycle(tracks, contexts); cycle !== null; cycle = SidechainCycles.cycle(tracks, contexts)) {
      const dropped = cycle.find((edge) => edge.own) ?? cycle[0];

      if (dropped === undefined) {
        return;
      }

      const track = tracks.find((candidate) => candidate.id === dropped.track);
      const insert = track?.inserts[dropped.insert];

      if (track === undefined || insert === undefined) {
        return;
      }

      track.inserts = track.inserts.map((candidate, index) => (index === dropped.insert ? { ...candidate, params: { ...(candidate.params as object), sidechain: null } } : candidate));

      warnings.push({
        kind: "fx",
        track: dropped.track,
        requested: `sc=${dropped.source}`,
        resolved: "",
        reason: "unknown-effect",
        message: `track \`${dropped.track}\`: the compressor keyed from \`${dropped.source}\` would close a sidechain loop; it listens to its own track.`,
      });
    }
  }

  private static cycle(tracks: readonly TrackPlan[], contexts: ReadonlyMap<string, AutoMixTrackContext>): SidechainEdge[] | null
  {
    const edges = SidechainCycles.edges(tracks, contexts);
    const visiting: SidechainEdge[] = [];
    const done = new Set<string>();

    const visit = (track: string): SidechainEdge[] | null => {
      for (const edge of edges.filter((candidate) => candidate.track === track)) {
        const open = visiting.findIndex((step) => step.track === edge.source);

        if (open !== -1 || edge.source === track) {
          return [...visiting.slice(open === -1 ? visiting.length : open), edge];
        }

        if (done.has(edge.source)) {
          continue;
        }

        visiting.push(edge);

        const found = visit(edge.source);

        visiting.pop();

        if (found !== null) {
          return found;
        }
      }

      done.add(track);

      return null;
    };

    for (const track of tracks) {
      const found = done.has(track.id) ? null : visit(track.id);

      if (found !== null) {
        return found;
      }
    }

    return null;
  }

  private static edges(tracks: readonly TrackPlan[], contexts: ReadonlyMap<string, AutoMixTrackContext>): SidechainEdge[]
  {
    const ids = new Set(tracks.map((track) => track.id));

    return tracks.flatMap((track) => {
      const context = contexts.get(track.id);
      const fxEnd = context?.instrumentInserts ?? 0;
      const fxStart = fxEnd - (context?.fxInserts ?? 0);

      return track.inserts.flatMap((insert, index) => {
        const source = (insert.params as { sidechain?: unknown } | null)?.sidechain;

        return typeof source === "string" && ids.has(source) ? [{ track: track.id, insert: index, source, own: index >= fxStart && index < fxEnd }] : [];
      });
    });
  }
}
