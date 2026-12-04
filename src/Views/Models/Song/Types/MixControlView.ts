import type { MixFallbackControl } from "./MixFallbackControl";

export type MixControlView = {
  readonly kind: "macro";
  readonly key: string;
  readonly name: string;
  readonly target: string;
  readonly value01: number;
  readonly display: string;
  readonly format: (value01: number) => string;
  readonly active: boolean;
} | {
  readonly kind: "mix";
  readonly key: string;
  readonly name: MixFallbackControl;
  readonly target: string;
  readonly value01: number;
  readonly display: string;
  readonly format: (value01: number) => string;
  readonly active: true;
};
