export interface ProjectFileActions
{
  readonly admit: (path: string, purpose: "open" | "save") => Promise<{ readonly path: string; readonly exists: boolean }>;
  readonly open: (path: string) => Promise<void>;
  readonly create: (name?: string) => Promise<void>;
}
