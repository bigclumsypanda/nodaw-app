import { MIX_INTENTS } from "../Config/MixIntents";

export class MixIntentResolver
{
  static deltas(intents: readonly string[]): Readonly<Record<string, number>> | null
  {
    const deltas: Record<string, number> = {};

    for (const intent of intents) {
      const moves = MIX_INTENTS[intent];

      if (moves === undefined) {
        return null;
      }

      for (const move of moves) {
        // Rounded so composed intents stay deterministic and the score text carries no float noise.
        deltas[move.param] = Math.round(((deltas[move.param] ?? 0) + move.delta) * 10_000) / 10_000;
      }
    }

    return deltas;
  }
}
