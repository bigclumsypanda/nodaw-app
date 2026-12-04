import { FX_EQ_SHAPES, FX_LIMITS } from "@/Domain/Music/Score/Config/FxKinds";
import type { FxEqBandDef } from "@/Domain/Music/Score/Types/ScoreAst";

import { EqResponse } from "./EqResponse";

export class EqBandDrag
{
  private static readonly Q_STEP = 1.15;
  private static readonly MAX_POINTS = FX_LIMITS.maxBands - 2;

  static added(bands: readonly FxEqBandDef[], at: { readonly x: number; readonly y: number }): FxEqBandDef[]
  {
    if (bands.length >= EqBandDrag.MAX_POINTS) {
      return [...bands];
    }

    return [...bands, { hz: EqBandDrag.hz(at.x), gainDb: EqBandDrag.gain(at.y), q: 1, shape: "bell" }];
  }

  static moved(bands: readonly FxEqBandDef[], index: number, to: { readonly x: number; readonly y: number }): FxEqBandDef[]
  {
    return bands.map((band, at) => {
      if (at !== index) {
        return band;
      }

      const cut = band.shape === "lowcut" || band.shape === "highcut";

      return { ...band, hz: EqBandDrag.hz(to.x), gainDb: cut ? 0 : EqBandDrag.gain(to.y) };
    });
  }

  static reshaped(bands: readonly FxEqBandDef[], index: number): FxEqBandDef[]
  {
    return bands.map((band, at) => {
      if (at !== index) {
        return band;
      }

      const shape = FX_EQ_SHAPES[(FX_EQ_SHAPES.indexOf(band.shape) + 1) % FX_EQ_SHAPES.length] ?? "bell";

      return { ...band, shape, gainDb: shape === "lowcut" || shape === "highcut" ? 0 : band.gainDb };
    });
  }

  static widened(bands: readonly FxEqBandDef[], index: number, deltaY: number): FxEqBandDef[]
  {
    const factor = deltaY < 0 ? EqBandDrag.Q_STEP : 1 / EqBandDrag.Q_STEP;

    return EqBandDrag.changed(bands, index, { q: Math.round(Math.min(10, Math.max(0.1, (bands[index]?.q ?? 1) * factor)) * 100) / 100 });
  }

  static changed(bands: readonly FxEqBandDef[], index: number, patch: Partial<FxEqBandDef>): FxEqBandDef[]
  {
    return bands.map((band, at) => (at === index ? { ...band, ...patch } : band));
  }

  static cut(params: Readonly<Record<string, number>>, name: "hp" | "lp", on: boolean): Record<string, number>
  {
    const { [name]: _removed, ...rest } = params;

    return on ? { ...rest, [name]: name === "hp" ? 80 : 12_000 } : rest;
  }

  private static hz(x: number): number
  {
    return Math.round(Math.min(20_000, Math.max(20, EqResponse.hzAt(x))));
  }

  private static gain(y: number): number
  {
    return Math.round(Math.min(24, Math.max(-24, EqResponse.dbAt(y))) * 2) / 2;
  }
}
