export interface FreePluginEntry
{
  readonly id: string;
  readonly name: string;
  readonly vendor: string;
  readonly version: string;
  readonly kind: "instrument" | "effect";
  readonly about: string;
  readonly licence: string;
  readonly licenceUrl: string | null;
  readonly homepage: string;
  readonly terms?: string | null;
  readonly bytes: number;
  readonly installed: string | null;
  readonly compatible: boolean;
}
