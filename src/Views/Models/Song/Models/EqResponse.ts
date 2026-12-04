import type { FxEqBandDef, FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

import { MIX_EQ_VIEW } from "../Config/MixEffectsConfig";

// Same RBJ biquads as the engine (crates/dsp/src/dsp/biquad.rs), evaluated at 48 kHz.
export class EqResponse
{
  private static readonly SAMPLE_RATE = 48_000;

  static gainDb(slot: FxSlotDef, hz: number): number
  {
    return EqResponse.bands(slot).reduce((sum, band) => sum + EqResponse.bandDb(band, hz), 0);
  }

  static bands(slot: FxSlotDef): FxEqBandDef[]
  {
    const hp = slot.params["hp"];
    const lp = slot.params["lp"];

    return [
      ...(hp === undefined ? [] : [{ hz: hp, gainDb: 0, q: 0.71, shape: "lowcut" as const }]),
      ...slot.bands,
      ...(lp === undefined ? [] : [{ hz: lp, gainDb: 0, q: 0.71, shape: "highcut" as const }]),
    ];
  }

  static path(slot: FxSlotDef): string
  {
    const steps = MIX_EQ_VIEW.points;
    const points: string[] = [];

    for (let index = 0; index <= steps; index += 1) {
      const x = (index / steps) * MIX_EQ_VIEW.width;

      points.push(`${index === 0 ? "M" : "L"}${x.toFixed(1)},${EqResponse.y(EqResponse.gainDb(slot, EqResponse.hzAt(x))).toFixed(1)}`);
    }

    return points.join(" ");
  }

  static x(hz: number): number
  {
    const span = Math.log(MIX_EQ_VIEW.maxHz / MIX_EQ_VIEW.minHz);

    return (Math.log(hz / MIX_EQ_VIEW.minHz) / span) * MIX_EQ_VIEW.width;
  }

  static hzAt(x: number): number
  {
    return MIX_EQ_VIEW.minHz * (MIX_EQ_VIEW.maxHz / MIX_EQ_VIEW.minHz) ** (x / MIX_EQ_VIEW.width);
  }

  static y(db: number): number
  {
    const clamped = Math.max(-MIX_EQ_VIEW.rangeDb, Math.min(MIX_EQ_VIEW.rangeDb, db));

    return MIX_EQ_VIEW.height / 2 - (clamped / MIX_EQ_VIEW.rangeDb) * (MIX_EQ_VIEW.height / 2);
  }

  static dbAt(y: number): number
  {
    return ((MIX_EQ_VIEW.height / 2 - y) / (MIX_EQ_VIEW.height / 2)) * MIX_EQ_VIEW.rangeDb;
  }

  private static bandDb(band: FxEqBandDef, hz: number): number
  {
    const [b0, b1, b2, a0, a1, a2] = EqResponse.coefficients(band);
    const w = (2 * Math.PI * hz) / EqResponse.SAMPLE_RATE;
    const [cos1, sin1, cos2, sin2] = [Math.cos(w), Math.sin(w), Math.cos(2 * w), Math.sin(2 * w)];
    const numerator = Math.hypot(b0 + b1 * cos1 + b2 * cos2, b1 * sin1 + b2 * sin2);
    const denominator = Math.hypot(a0 + a1 * cos1 + a2 * cos2, a1 * sin1 + a2 * sin2);

    return 20 * Math.log10(Math.max(numerator / denominator, 1e-6));
  }

  // RBJ cookbook coefficients `[b0, b1, b2, a0, a1, a2]`.
  private static coefficients(band: FxEqBandDef): [number, number, number, number, number, number]
  {
    const w0 = (2 * Math.PI * Math.min(band.hz, EqResponse.SAMPLE_RATE * 0.49)) / EqResponse.SAMPLE_RATE;
    const alpha = Math.sin(w0) / (2 * band.q);
    const cos = Math.cos(w0);
    const a = 10 ** (band.gainDb / 40);
    const root = 2 * Math.sqrt(a) * alpha;

    switch (band.shape) {
      case "lowcut":
        return [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha];

      case "highcut":
        return [(1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha];

      case "lowshelf":
        return [
          a * (a + 1 - (a - 1) * cos + root),
          2 * a * (a - 1 - (a + 1) * cos),
          a * (a + 1 - (a - 1) * cos - root),
          a + 1 + (a - 1) * cos + root,
          -2 * (a - 1 + (a + 1) * cos),
          a + 1 + (a - 1) * cos - root,
        ];

      case "highshelf":
        return [
          a * (a + 1 + (a - 1) * cos + root),
          -2 * a * (a - 1 + (a + 1) * cos),
          a * (a + 1 + (a - 1) * cos - root),
          a + 1 - (a - 1) * cos + root,
          2 * (a - 1 - (a + 1) * cos),
          a + 1 - (a - 1) * cos - root,
        ];

      default:
        return [1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a];
    }
  }
}
