import type { TakeNote } from "../Interfaces/TakeNote";

export type TakeLead = {
  readonly notes: readonly TakeNote[];
  readonly source: "vocals" | "other";
  readonly confidence: number;
};
