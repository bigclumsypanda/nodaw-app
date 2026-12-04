import type { ReabankArticulation } from "./ReabankBank";

export interface ReabankParsedBank
{
  readonly name: string;
  readonly group: string;
  readonly id: string | null;
  readonly clone: string | null;
  readonly articulations: ReabankArticulation[];
}
