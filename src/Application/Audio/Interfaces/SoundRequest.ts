export interface SoundRequest
{
  readonly text: string;
  readonly tokens: readonly string[];
  readonly nouns: readonly string[];
  readonly variants: readonly string[];
  readonly roles: ReadonlySet<string>;
  readonly electronic: boolean;
  readonly effects: boolean;
}
