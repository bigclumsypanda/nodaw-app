import type { LiveMeterShadeProps } from "./LiveMeterShadeProps";

export interface LevelMeterProps extends LiveMeterShadeProps
{
  readonly className: string;
  readonly label?: string;
  readonly testId?: string;
}
