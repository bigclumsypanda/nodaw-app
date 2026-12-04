export interface InstalledPluginRecord
{
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly files: readonly string[];
  readonly source: "catalog" | "file";
}
