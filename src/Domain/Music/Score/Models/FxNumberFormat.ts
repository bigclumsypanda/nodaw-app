export class FxNumberFormat
{
  static number(value: number): string
  {
    return String(Number(value.toFixed(3)));
  }

  static signed(value: number): string
  {
    const text = FxNumberFormat.number(value);

    return value > 0 ? `+${text}` : text;
  }

  static hz(value: number): string
  {
    const kilohertz = value >= 1000 && Number.isInteger(value) && value % 10 === 0;

    return kilohertz ? `${FxNumberFormat.number(value / 1000)}k` : FxNumberFormat.number(value);
  }

  // Rounded so kilohertz converts without float residue (`2.01k` is 2010, not 2009.999...).
  static kilo(value: number, kilohertz: boolean): number
  {
    return kilohertz ? Math.round(value * 1_000_000) / 1000 : value;
  }

  static parseHz(raw: string): number
  {
    const match = /^(\d+(?:\.\d+)?)(k?)$/u.exec(raw.toLowerCase());

    return match === null ? Number.NaN : FxNumberFormat.kilo(Number(match[1]), match[2] === "k");
  }
}
