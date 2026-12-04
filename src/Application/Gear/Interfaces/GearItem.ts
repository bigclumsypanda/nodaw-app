import type { GearEntry } from "@/Application/Ports/Interfaces/GearLibraryPort";

export interface GearItem extends GearEntry
{
  readonly id: string;
  readonly tags?: readonly string[];
}
