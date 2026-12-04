export interface SongListActions
{
  readonly play: (id: string) => void;
  readonly open: (id: string) => void;
  readonly rename: (id: string) => void;
  readonly duplicate: (id: string) => void;
  readonly remove: (id: string) => void;
  readonly move: (from: number, to: number) => void;
}
