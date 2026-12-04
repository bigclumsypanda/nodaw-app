import { TAKE_DRUM_HAT_ORDER, TAKE_DRUM_MAIN_ORDER } from "../Config/TakeSketchConfig";
import type { TakeDrumHit } from "../Types/TakeDrumHit";
import type { TakeBarGrid } from "./TakeBarGrid";

export class TakeDrumWriter
{
  static clip(hits: readonly TakeDrumHit[], grid: TakeBarGrid, from: number, to: number): { readonly pattern: string; readonly hats: string; readonly fill: boolean } | null
  {
    const bars = Array.from({ length: to - from }, (_, offset) => TakeDrumWriter.bar(hits, grid, from + offset));

    if (bars.every((bar) => bar.main.every((step) => step === ".") && bar.hats.every((step) => step === "."))) {
      return null;
    }

    const keys = bars.map((bar) => `${bar.main.join(" ")}|${bar.hats.join(" ")}`);
    const body = keys.length > 2 ? keys.slice(0, -1) : keys;
    const single = TakeDrumWriter.mostCommon(body);

    const pairs = TakeDrumWriter.mostCommonPair(body);

    const alternates = pairs !== null && single.count * 2 < body.length && pairs.count * 2 >= body.length / 2;
    const chosen = alternates ? pairs.value.split("#") : [single.value];
    const lastKey = keys.at(-1) ?? "";
    const fill = keys.length > 2 && !chosen.includes(lastKey) && TakeDrumWriter.onsets(lastKey) >= TakeDrumWriter.onsets(chosen[0] ?? "");
    const main = chosen.map((key) => key.split("|")[0] ?? "").join(" | ");
    const hats = chosen.map((key) => key.split("|")[1] ?? "").join(" | ");

    return { pattern: main, hats: /[^.| ]/.test(hats) ? hats : "", fill };
  }

  static bar(hits: readonly TakeDrumHit[], grid: TakeBarGrid, index: number): { readonly main: string[]; readonly hats: string[] }
  {
    const main = new Array<string>(grid.stepsPerBar).fill(".");
    const hats = new Array<string>(grid.stepsPerBar).fill(".");

    for (const hit of hits) {
      if (grid.barOf(hit.time) !== index) {
        continue;
      }

      const step = grid.stepOf(index, hit.time);
      const isHat = TAKE_DRUM_HAT_ORDER.includes(hit.lane);
      const steps = isHat ? hats : main;
      const order = isHat ? TAKE_DRUM_HAT_ORDER : TAKE_DRUM_MAIN_ORDER;
      const current = steps[step] ?? ".";
      const better = current === "." || order.indexOf(hit.lane) < order.indexOf(current === "x" ? "h" : current);

      if (order.includes(hit.lane) && better) {
        steps[step] = hit.lane === "h" ? "x" : hit.lane;
      }
    }

    return { main, hats };
  }

  private static mostCommonPair(body: readonly string[]): ReturnType<typeof TakeDrumWriter.mostCommon> | null
  {
    if (body.length < 4) {
      return null;
    }

    const even = body.slice(0, body.length - (body.length % 2));

    return TakeDrumWriter.mostCommon(even.flatMap((_, index, all) => (index % 2 === 0 ? [`${all[index] ?? ""}#${all[index + 1] ?? ""}`] : [])));
  }

  private static mostCommon(values: readonly string[]): { readonly value: string; readonly count: number }
  {
    const counts = new Map<string, number>();

    for (const value of values) {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }

    let best = { value: values[0] ?? "", count: 0 };

    for (const [value, count] of counts) {
      if (count > best.count) {
        best = { value, count };
      }
    }

    return best;
  }

  private static onsets(key: string): number
  {
    return key.split(/[ |#]/).filter((step) => step !== "." && step !== "").length;
  }
}
