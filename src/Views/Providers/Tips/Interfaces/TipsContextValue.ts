import type { TipSignal } from "@/Application/Tips/Types/TipSignal";

export interface TipsContextValue
{
  readonly enabled: boolean;
  readonly setEnabled: (enabled: boolean) => void;
  readonly used: boolean;
  readonly reset: () => void;
  readonly signal: (signal: TipSignal) => void;
  readonly openSetting: (target: string) => void;
}
