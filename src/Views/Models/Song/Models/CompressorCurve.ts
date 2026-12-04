import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

import { MIX_COMPRESSOR_VIEW } from "../Config/MixEffectsConfig";

export class CompressorCurve
{
  static outputDb(slot: FxSlotDef, inputDb: number): number
  {
    const threshold = slot.params["thr"] ?? -18;
    const ratio = slot.params["ratio"] ?? 4;
    const knee = slot.params["knee"] ?? 6;
    const makeup = slot.params["makeup"] ?? 0;
    const over = inputDb - threshold;
    const scale = 1 - 1 / ratio;
    let reduction = 0;

    if (over >= knee / 2) {
      reduction = over * scale;
    } else if (over > -knee / 2) {
      const position = over + knee / 2;

      reduction = (position * position * scale) / (2 * Math.max(knee, 1e-3));
    }

    return inputDb - reduction + makeup;
  }

  static path(slot: FxSlotDef): string
  {
    const { floorDb, size } = MIX_COMPRESSOR_VIEW;
    const points: string[] = [];

    for (let input = floorDb; input <= 0; input += 1) {
      const x = ((input - floorDb) / -floorDb) * size;
      const output = Math.max(floorDb, Math.min(0, CompressorCurve.outputDb(slot, input)));
      const y = size - ((output - floorDb) / -floorDb) * size;

      points.push(`${input === floorDb ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
    }

    return points.join(" ");
  }
}
