import type { TakeSection } from "../Interfaces/TakeSection";
import type { TakeEnergy } from "./TakeEnergy";

export type TakeSectionEnergy = {
  readonly section: TakeSection;
  readonly occurrence: number;
  readonly energy: TakeEnergy;
  readonly sungBars: number;
  readonly notesPerBar: number | null;
  readonly heldShare: number | null;
};
