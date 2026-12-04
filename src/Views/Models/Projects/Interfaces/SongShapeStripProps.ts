export interface SongShapeStripProps
{
  readonly form: readonly { readonly section: string; readonly bars: number }[];
  readonly size?: "sm" | "md";
  readonly className?: string;
}
