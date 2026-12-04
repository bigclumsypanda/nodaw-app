export interface DependencyIssue
{
  readonly id: string;
  readonly expectedVersion: string;
  readonly expectedHash: string;
  readonly state: "missing" | "version-mismatch" | "hash-mismatch";
}
