export interface ProjectAutosaveDependencies
{
  currentRevision(): number;
  persistedRevision(): number;
  canonicalPath(): string | null;
  // Advance persistedRevision only to the captured revision; throw external_conflict on an outside modification.
  saveRevision(revision: number): Promise<void>;
  onSettled?(): void;
}
