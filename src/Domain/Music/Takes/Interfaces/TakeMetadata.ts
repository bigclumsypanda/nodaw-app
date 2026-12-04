import type { TakeMeter } from "../Types/TakeMeter";

export interface TakeMetadata
{
  readonly tempo: number | null;
  readonly key: { readonly tonic: number; readonly mode: "major" | "minor" } | null;
  readonly meter: TakeMeter | null;
  readonly sections: readonly { readonly tag: string; readonly lines: readonly string[] }[];
}
