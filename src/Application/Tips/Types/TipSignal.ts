export type TipSignal = { readonly kind: "focus" } | { readonly kind: "heavyLoad" } | { readonly kind: "sound"; readonly track: string } | { readonly kind: "effects"; readonly track: string } | {
  readonly kind: "soundEffect";
} | {
  readonly kind: "turnFinished";
  readonly edited: boolean;
};
