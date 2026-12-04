import { FX_EQ_DEFAULT_Q, FX_EQ_SHAPES } from "@/Domain/Music/Score/Config/FxKinds";
import type { FxEqBandDef, FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

export class FxSlotItems
{
  static tuned(preset: readonly FxSlotDef[], written: readonly FxSlotDef[]): FxSlotDef[]
  {
    const slots = [...preset];
    const replaced = new Set<number>();

    for (const effect of written) {
      const index = slots.findIndex((slot, at) => slot.kind === effect.kind && at < preset.length && !replaced.has(at));

      if (index === -1) {
        slots.push(effect);
        continue;
      }

      slots[index] = effect;
      replaced.add(index);
    }

    return slots;
  }

  static slot(effect: Record<string, unknown>): FxSlotDef
  {
    const kind = String(effect["kind"]);
    const text = (key: string): string | null => (typeof effect[key] === "string" ? effect[key] : null);
    const own = kind === "plugin" ? {} : ((effect["params"] as Record<string, unknown> | undefined) ?? {});
    const params = Object.fromEntries(Object.entries(own).filter((entry): entry is [string, number] => typeof entry[1] === "number"));

    return {
      kind,
      name: text("name"),
      bypass: effect["off"] === true,
      arg: text("note") ?? text("space") ?? text("algorithm")?.toLowerCase() ?? text("sound") ?? FxSlotItems.positions(effect["at"]),
      bands: ((effect["bands"] as Array<Record<string, unknown>> | undefined) ?? []).map((band) => FxSlotItems.band(band)),
      flags: effect["pingpong"] === true ? ["pingpong"] : [],
      params,
      words: text("sidechain") === null ? {} : { sc: text("sidechain") ?? "" },
    };
  }

  private static positions(at: unknown): string | null
  {
    const written = Array.isArray(at) ? at.filter((part) => typeof part === "string" || typeof part === "number") : [at];
    const list = written.flatMap((part) => (typeof part === "string" || typeof part === "number" ? String(part).split(",") : []));
    const positions = list.map((position) => position.trim().replace(/^@/u, "")).filter((position) => position !== "");

    return positions.length === 0 ? null : `@${positions.join(",")}`;
  }

  private static band(band: Record<string, unknown>): FxEqBandDef
  {
    const shape = FX_EQ_SHAPES.find((candidate) => candidate === band["shape"]) ?? "bell";

    return { hz: Number(band["hz"]), gainDb: typeof band["gain"] === "number" ? band["gain"] : 0, q: typeof band["q"] === "number" ? band["q"] : FX_EQ_DEFAULT_Q[shape], shape };
  }
}
