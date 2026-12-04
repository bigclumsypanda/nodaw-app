import type { PhraseShape } from "../../Expansion/Types/PhrasingSettings";

export class PhraseArc
{
  static at(shape: PhraseShape, t: number): number
  {
    const position = Math.max(0, Math.min(1, t));

    switch (shape) {
      case "arch":
        return Math.sin(Math.PI * position);
      case "rise":
        return position;
      case "fall":
        return 1 - position;
      default:
        return 1;
    }
  }
}
