export interface ReferenceSongSource
{
  readonly name: string;
  readonly text: string;
  readonly sounds: ReadonlyMap<string, string>;
}
