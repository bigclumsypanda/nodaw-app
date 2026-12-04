import type { SyntheticSection } from "./SyntheticSection";

export type SyntheticTakeInput = {
  readonly tempo: number;
  readonly tonic: number;
  readonly mode: "major" | "minor";
  readonly sections: readonly SyntheticSection[];
  readonly swing?: boolean;
  readonly drift?: number;
};
