import type { TipChoice } from "@/Application/Tips/Interfaces/TipChoice";

export interface TipPopoverProps
{
  readonly choice: TipChoice;
  readonly anchor: HTMLElement;
  readonly onOk: () => void;
  readonly onHide: () => void;
  readonly onSettings: () => void;
}
