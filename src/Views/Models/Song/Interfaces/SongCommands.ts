export interface SongCommands
{
  readonly activate: (id: string) => void;
  readonly step: (direction: -1 | 1) => void;
  readonly create: () => void;
  readonly fromTake: (name: string, score: string) => boolean;
  readonly duplicate: (id: string) => void;
  readonly rename: (id: string, name: string) => string | null;
  readonly remove: (id: string) => void;
  readonly move: (from: number, to: number) => void;
}
