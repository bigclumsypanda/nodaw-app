export interface InstrumentGlyph
{
  readonly layers: readonly {
    readonly rotate?: number;
    readonly paths: readonly string[];
  }[];
}
