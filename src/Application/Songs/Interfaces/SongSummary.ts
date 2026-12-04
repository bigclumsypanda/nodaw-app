export interface SongSummary
{
  readonly id: string;
  readonly name: string;
  readonly tempo: number;
  readonly key: string;
  readonly meter: string;
  readonly durationSeconds: number;
  readonly bars: number;
  readonly form: readonly { readonly section: string; readonly bars: number }[];
  readonly sectionCount: number;
  readonly trackCount: number;
  readonly layerCount: number;
  readonly clipCount: number;
  readonly macroCount: number;
  readonly variantCount: number;
  readonly roles: readonly { readonly role: string; readonly count: number }[];
  readonly tracks: readonly { readonly name: string; readonly role: string; readonly sound: string }[];
  readonly profile: string | null;
  readonly target: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
