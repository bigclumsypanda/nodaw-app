export interface SfizzLibrarySound
{
  readonly name: string;
  readonly file: string;
  readonly role: string;
  readonly tags: readonly string[];
  readonly volumeDb: number;
  readonly keyswitches: readonly { readonly key: number; readonly title: string }[];
  readonly defaultKeyswitch: number | null;
  readonly controls?: readonly { readonly cc: number; readonly title: string }[];
  readonly playableRange?: readonly [number, number] | null;
  readonly stateSha256: string;
}

export interface SfizzLibrarySounds
{
  readonly library: string;
  readonly sounds: readonly SfizzLibrarySound[];
  readonly notes: readonly string[];
}
