import type { ClipSelection } from "./ClipSelection";

export interface SongPartRef
{
  readonly section: string;
  readonly occurrence: number;
  readonly variant: string | null;
}

export interface SongVariantPreview
{
  readonly columnIndex: number;
  readonly variant: string | null;
}

export interface SongSelection
{
  readonly part: SongPartRef | null;
  readonly parts: readonly SongPartRef[];
  readonly track: string | null;
  readonly cell: ClipSelection | null;
  readonly previewVariant: SongVariantPreview | null;
}
