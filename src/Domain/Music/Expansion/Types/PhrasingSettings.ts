import type { PEDAL_MODES, PHRASE_SHAPES } from "../Config/PhrasingData";

export type PhraseShape = (typeof PHRASE_SHAPES)[number];

export type PhrasingSettings = {
  readonly shape: PhraseShape;
  readonly dynamics: number;
  readonly phraseBars: number | null;
  readonly expression: boolean;
  readonly vibrato: number;
  readonly pedal: (typeof PEDAL_MODES)[number];
  readonly shapesVelocity: boolean;
};
