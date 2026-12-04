export interface DxSysexOperatorFields
{
  readonly rates: readonly [number, number, number, number];
  readonly levels: readonly [number, number, number, number];
  readonly breakPoint: number;
  readonly leftDepth: number;
  readonly rightDepth: number;
  readonly leftCurve: number;
  readonly rightCurve: number;
  readonly rateScaling: number;
  readonly ampModSensitivity: number;
  readonly velocitySensitivity: number;
  readonly level: number;
  readonly fixed: boolean;
  readonly coarse: number;
  readonly fine: number;
  readonly detune: number;
}
