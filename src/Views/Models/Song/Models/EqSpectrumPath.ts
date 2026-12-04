import { MIX_EQ_SPECTRUM, MIX_EQ_VIEW } from "../Config/MixEffectsConfig";

export class EqSpectrumPath
{
  static line(levels: readonly number[]): string
  {
    return EqSpectrumPath.points(levels).map(([x, y], band) => `${band === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  }

  static area(levels: readonly number[]): string
  {
    if (levels.length === 0) {
      return "";
    }

    const edge = EqSpectrumPath.points(levels).map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

    return `M0,${MIX_EQ_VIEW.height} ${edge} L${MIX_EQ_VIEW.width},${MIX_EQ_VIEW.height} Z`;
  }

  private static points(levels: readonly number[]): Array<[number, number]>
  {
    const span = -MIX_EQ_SPECTRUM.floorDb;

    return levels.map((level, band) => {
      const x = ((band + 0.5) / levels.length) * MIX_EQ_VIEW.width;
      const height = Math.min(Math.max((level - MIX_EQ_SPECTRUM.floorDb) / span, 0), 1);

      return [x, MIX_EQ_VIEW.height * (1 - height)];
    });
  }
}
