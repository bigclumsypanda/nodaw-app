export class MacroLabel
{
  static of(name: string): string
  {
    const spaced = name.replace(/_/gu, " ").trim();
    const [first = ""] = spaced;

    return first.toLocaleUpperCase() + spaced.slice(first.length);
  }
}
