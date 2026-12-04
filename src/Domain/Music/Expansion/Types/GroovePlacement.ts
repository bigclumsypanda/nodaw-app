import type { GrooveLane } from "./GrooveLane";
import type { GrooveMeter } from "./GrooveMeter";
import type { SongFeel } from "./SongFeel";

export type GroovePlacement = {
  readonly params: Readonly<Record<string, string | number | boolean>>;
  readonly songFeel: SongFeel;
  readonly role: string;
  readonly lane: GrooveLane | null;
  readonly offsetInBar: number;
  readonly meter: GrooveMeter;
  readonly barKey: string;
  readonly strikeKey: string;
  readonly noteKey: string;
  readonly velocity: number;
  readonly frozen: boolean;
};
