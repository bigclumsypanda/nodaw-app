export class FxPresetNames
{
  static readable(name: string): string
  {
    const words = name.replace(/-/gu, " ");

    return words.charAt(0).toUpperCase() + words.slice(1);
  }
}
