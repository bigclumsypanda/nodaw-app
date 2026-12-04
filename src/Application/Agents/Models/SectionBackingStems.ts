import { PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";
import type { StemMeasurementLookup } from "@/Application/Audio/Interfaces/StemMeasurementLookup";
import { PlanHashing } from "@/Application/Audio/Models/PlanHashing";
import { PlanNoteIds } from "@/Application/Audio/Models/PlanNoteIds";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";
import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";

import { LISTEN_BACKING } from "../Config/ListenBackingConfig";
import type { BackingSection } from "../Types/BackingSection";

export class SectionBackingStems
{
  static items(plan: RenderPlan, voices: ReadonlySet<string>, sections: readonly { readonly label: string; readonly start: number; readonly end: number }[]): Map<string, StemAnalysisItem[]>
  {
    // A vocal track stays in the graph (a sidechain may listen to it), muted and without clips so no take file loads.
    const silent = (track: TrackPlan): TrackPlan => ({ ...track, mute: true, ...(track.instrument.kind === "clip" ? { instrument: { ...track.instrument, params: { regions: [] } } } : {}) });
    const backing: RenderPlan = { ...plan, tracks: plan.tracks.map((track) => (voices.has(track.id) ? silent(track) : track)), hash: "" };

    backing.hash = PlanHashing.planHash({ ...backing, events: PlanNoteIds.canonical(plan.events) });

    const packs = backing.dependencies.map((dependency) => dependency.hash).join(",");
    const items = new Map<string, StemAnalysisItem[]>();

    for (const section of sections) {
      const from = Math.round(section.start * PLAN_SAMPLE_RATE);
      const to = Math.round(section.end * PLAN_SAMPLE_RATE);
      const step = LISTEN_BACKING.windowSeconds * PLAN_SAMPLE_RATE;
      const own: StemAnalysisItem[] = [];

      for (let start = from; start < to; start += step) {
        const window = { fromFrame: start, toFrame: Math.min(to, start + step) };
        const extra = PlanHashing.stringHash(`backing:${JSON.stringify(window)}:${JSON.stringify(backing.tempoMap.changes)}:${packs}`);

        own.push({ key: `${backing.hash}-${extra.toString(16).padStart(8, "0")}`, identity: `#backing:${section.label}:${own.length}`, plan: backing, windows: [window] });
      }

      items.set(section.label, own);
    }

    return items;
  }

  static read(items: ReadonlyMap<string, readonly StemAnalysisItem[]>, bars: ReadonlyMap<string, number>, stems: StemMeasurementLookup): Map<string, BackingSection>
  {
    const out = new Map<string, BackingSection>();

    for (const [label, own] of items) {
      const windows = own.map((item) => ({ item, metrics: stems.find(item.key, item.identity) }));

      if (windows.some(({ metrics }) => metrics?.fresh !== true)) {
        continue;
      }

      let power = 0;
      let transients = 0;
      let seconds = 0;

      for (const { item, metrics } of windows) {
        const window = item.windows[0];
        const length = window === undefined ? 0 : (window.toFrame - window.fromFrame) / PLAN_SAMPLE_RATE;
        const lufs = metrics?.metrics.integratedLufs ?? null;

        power += lufs === null || !Number.isFinite(lufs) ? 0 : length * 10 ** (lufs / 10);
        transients += (metrics?.metrics.transientsPerSecond ?? 0) * length;
        seconds += length;
      }

      out.set(label, {
        lufs: seconds > 0 && power > 0 ? 10 * Math.log10(power / seconds) : -70,
        onsetsPerBar: Math.round((transients / Math.max(1, bars.get(label) ?? 1)) * 10) / 10,
      });
    }

    return out;
  }
}
