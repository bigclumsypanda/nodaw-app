import type { ContentProgress } from "@/Application/Ports/Interfaces/ContentProgress";

export interface UserLibraryState
{
  readonly importing: { readonly source: string; readonly progress: ContentProgress | null } | null;
  readonly last: { readonly name: string; readonly instruments: number; readonly notes: readonly string[] } | null;
  readonly error: string | null;
}
