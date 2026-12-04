import type { TipsPreference } from "@/Application/Preferences/Interfaces/TipsPreference";

import { TIP_PACING, TIPS, TURN_TIPS } from "../Config/TipsConfig";
import type { TipChoice } from "../Interfaces/TipChoice";
import type { TipDefinition } from "../Interfaces/TipDefinition";
import type { TipId } from "../Types/TipId";
import type { TipSignal } from "../Types/TipSignal";

export class TipCoach
{
  private readonly waiting = new Map<TipId, { readonly keys: readonly string[]; readonly at: number }>();
  private readonly shownNow = new Set<TipId>();
  private readonly startedAt: number;
  private closedAt = Number.NEGATIVE_INFINITY;
  private count = 0;

  constructor(now: number)
  {
    this.startedAt = now;
  }

  signal(signal: TipSignal, now: number): void
  {
    switch (signal.kind) {
      case "focus":
        this.raise("chatFocus", null, now);
        break;
      case "heavyLoad":
        this.raise("cpuLoad", null, now);
        break;
      case "sound":
        this.raise("trackSound", signal.track, now);
        break;
      case "effects":
        this.raise("trackEffects", signal.track, now);
        break;
      case "soundEffect":
        this.raise("soundEffects", null, now);
        break;

      case "turnFinished":
        if (signal.edited) {
          this.raise("export", null, now);
        }

        for (const id of TURN_TIPS) {
          this.raise(id, null, now);
        }
    }
  }

  next(now: number, preference: TipsPreference, place: (tip: TipDefinition, keys: readonly string[]) => string | null): TipChoice | null
  {
    if (!preference.enabled || this.count >= TIP_PACING.perSession || now - this.closedAt < TIP_PACING.cooldownMs) {
      return null;
    }

    for (const [id, entry] of this.waiting) {
      if (now - entry.at > TIP_PACING.pendingMs) {
        this.waiting.delete(id);
      }
    }

    for (const tip of TIPS) {
      const entry = this.waiting.get(tip.id);

      if (entry === undefined || !this.allows(tip, preference, now)) {
        continue;
      }

      if (tip.id === "export" && this.trackTipWaits(preference, now)) {
        continue;
      }

      const key = place(tip, entry.keys);

      if (key !== null) {
        return { tip, key: key === "" ? null : key };
      }
    }

    return null;
  }

  returned(now: number): void
  {
    for (const [id, entry] of this.waiting) {
      this.waiting.set(id, { ...entry, at: now });
    }
  }

  opened(tip: TipId): void
  {
    this.waiting.delete(tip);
    this.shownNow.add(tip);
    this.count += 1;
  }

  closed(now: number): void
  {
    this.closedAt = now;
  }

  private raise(id: TipId, key: string | null, now: number): void
  {
    const keys = this.waiting.get(id)?.keys ?? [];

    this.waiting.set(id, { keys: key === null || keys.includes(key) ? keys : [...keys, key], at: now });
  }

  private allows(tip: TipDefinition, preference: TipsPreference, now: number): boolean
  {
    if (this.shownNow.has(tip.id) || preference.hidden.includes(tip.id) || preference.followed.includes(tip.id) || (preference.shown[tip.id] ?? 0) >= tip.maxShows) {
      return false;
    }

    return tip.after === undefined || (preference.turns >= tip.after.turns && now - this.startedAt >= tip.after.minutes * 60_000);
  }

  private trackTipWaits(preference: TipsPreference, now: number): boolean
  {
    return TIPS.some((tip) => (tip.id === "trackSound" || tip.id === "trackEffects") && this.waiting.has(tip.id) && this.allows(tip, preference, now));
  }
}
