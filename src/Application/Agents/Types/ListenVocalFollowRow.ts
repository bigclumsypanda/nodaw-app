import type { TakeVocalStretch } from "@/Domain/Music/Takes/Types/TakeVocalStretch";

export type ListenVocalFollowRow = {
  readonly label: string;
  readonly from: number;
  readonly bars: number;
  readonly start: number;
  readonly end: number;
  readonly stretch: TakeVocalStretch | null;
  readonly db: number;
  readonly onsets: number;
  readonly measured: boolean;
};
