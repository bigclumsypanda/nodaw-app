import type { GearItem } from "@/Application/Gear/Interfaces/GearItem";

export interface GearPickerProps
{
  readonly kind: "amp" | "cab";
  readonly label: string;
  readonly disabled: boolean;
  readonly onPick: (item: GearItem) => void;
}
