export interface StoredWorkspaceFile
{
  // Bare file name, never a path.
  readonly name: string;
  readonly mediaType: string;
  readonly size: number;
  readonly sha256: string;
}
