import type { GearAssigner } from "../Models/GearAssigner";
import type { GearLibrary } from "../Models/GearLibrary";

export interface GearServices
{
  readonly library: GearLibrary;
  readonly assigner: GearAssigner;
}
