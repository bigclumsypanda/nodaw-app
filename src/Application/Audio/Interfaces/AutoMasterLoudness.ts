export interface AutoMasterLoudness
{
  readonly gainDb: number;
  readonly source: "measured" | "preset" | "explicit";
  readonly measuredLufs: number | null;
  readonly targetLufs: number;
}
