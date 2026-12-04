import { GUITAR_ACCOMPANIMENT_ROLES, GUITAR_AMP_ALGORITHMS, GUITAR_MIX_ROLE } from "@/Application/Audio/Config/AutoMixConfig";
import { AIRWINDOWS_KIND, AMP_KIND } from "@/Application/Audio/Config/DefaultMixChainConfig";
import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";

export class AutoMixRoles
{
  static of(role: string, instrumentInserts: readonly InsertPlan[]): string
  {
    if (!GUITAR_ACCOMPANIMENT_ROLES.has(role)) {
      return role;
    }

    return instrumentInserts.some((insert) => AutoMixRoles.isGuitarAmp(insert)) ? GUITAR_MIX_ROLE : role;
  }

  private static isGuitarAmp(insert: InsertPlan): boolean
  {
    if (insert.kind === AMP_KIND) {
      return true;
    }

    if (insert.kind !== AIRWINDOWS_KIND || typeof insert.params !== "object" || insert.params === null) {
      return false;
    }

    const algorithm = (insert.params as { readonly algorithm?: unknown }).algorithm;

    return typeof algorithm === "string" && GUITAR_AMP_ALGORITHMS.has(algorithm);
  }
}
