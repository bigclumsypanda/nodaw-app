import type { TipChoice } from "@/Application/Tips/Interfaces/TipChoice";

export interface ShownTip
{
  readonly choice: TipChoice;
  readonly element: HTMLElement;
}
