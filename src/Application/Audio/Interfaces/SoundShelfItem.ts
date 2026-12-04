export interface SoundShelfItem
{
  readonly id: string;
  readonly name: string;
  readonly source: string;
  readonly about: string;
  readonly roles?: readonly string[];
  readonly range?: string;
  readonly lanes?: readonly string[];
}
