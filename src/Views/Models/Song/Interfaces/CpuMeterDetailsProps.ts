import type { CpuMeterPartProps } from "./CpuMeterPartProps";

export interface CpuMeterDetailsProps extends CpuMeterPartProps
{
  readonly trackIds: () => readonly string[];
  readonly history: readonly number[];
}
