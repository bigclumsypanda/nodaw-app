export interface FreezeNote
{
  readonly midi: number;
  readonly onsetTick: number;
  readonly durationTicks: number;
  readonly velocity: number;
  readonly articulation: string | null;
  readonly technique?: string | null;
}

export interface FreezeGroup
{
  readonly onsetTick: number;
  readonly durationTicks: number;
  readonly velocity: number;
  readonly articulation: string | null;
  readonly technique: string | null;
  readonly midis: number[];
}

export interface FreezeInput
{
  readonly track: string;
  readonly section: string;
  readonly occurrence: number | null;
  readonly variant: string | null;
  readonly events: ReadonlyArray<FreezeNote>;
  readonly provenance: string;
  readonly barTicks: number;
}
