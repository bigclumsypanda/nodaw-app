import type { PerformedSection } from "../../Expansion/Types/PerformedTypes";
import type { TakeCleanVocal } from "../Types/TakeCleanVocal";
import type { TakeAnalysis } from "./TakeAnalysis";
import type { TakeMetadata } from "./TakeMetadata";

export interface TakeClipInput
{
  readonly take: {
    readonly name: string;
    readonly sha256: string;
    readonly analysis: TakeAnalysis | null;
    readonly metadata: TakeMetadata | null;
    readonly cleanVocals: readonly TakeCleanVocal[];
    readonly stems: Readonly<Record<string, string>>;
  };
  readonly stem: string;
  readonly params: Readonly<Record<string, string | number | boolean>>;
  readonly section: {
    readonly bars: number;
    readonly tempo: number;
    readonly meterNum: number;
    readonly meterDen: number;
    readonly keyTonic: number;
    readonly keyMode: string;
  };
  readonly following: readonly PerformedSection[];
}
