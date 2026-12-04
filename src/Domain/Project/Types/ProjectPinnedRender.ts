export interface ProjectPinnedRender
{
  readonly entry: string;
  readonly scope: "song" | "section";
  readonly section: string | null;
  readonly revision: number;
  readonly gen: number;
  readonly engine: string;
  readonly createdAt: string;
}
