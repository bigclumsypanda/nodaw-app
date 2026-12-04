import { AUTO_PAN_SPREAD } from "@/Application/Audio/Config/AutoMixConfig";
import type { AutoMixTrackContext } from "@/Application/Audio/Interfaces/AutoMixTrackContext";

export class AutoMixPanPlan
{
  static plan(contexts: ReadonlyMap<string, AutoMixTrackContext>): ReadonlyMap<string, number>
  {
    const pans = new Map<string, number>();
    const byRole = new Map<string, string[]>();

    for (const [track, context] of contexts) {
      if (context.parent !== null || context.explicitPan || context.autoOff || context.optedOut.has("pan") || AUTO_PAN_SPREAD[context.mixRole] === undefined) {
        continue;
      }

      byRole.set(context.mixRole, [...(byRole.get(context.mixRole) ?? []), track]);
    }

    for (const [role, tracks] of byRole) {
      const spread = AUTO_PAN_SPREAD[role] ?? 0;

      if (tracks.length < 2) {
        continue;
      }

      for (const [index, track] of tracks.entries()) {
        pans.set(track, Math.round((-spread + (2 * spread * index) / (tracks.length - 1)) * 100) / 100);
      }
    }

    for (const [track, context] of contexts) {
      const parentPan = context.parent === null ? undefined : pans.get(context.parent);

      if (parentPan !== undefined && !context.explicitPan && !context.autoOff && !context.optedOut.has("pan")) {
        pans.set(track, parentPan);
      }
    }

    return pans;
  }
}
