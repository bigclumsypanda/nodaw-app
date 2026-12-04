export class TakeTextParts
{
  static clip(line: string, limit: number): string
  {
    return line.length <= limit ? line : `${line.slice(0, Math.max(0, limit - 1))}…`;
  }

  static split(text: string, limit: number, continued: string): string[]
  {
    const parts: string[] = [];
    let current = "";

    for (const line of text.split("\n").flatMap((entry) => TakeTextParts.pieces(entry, limit - continued.length - 1))) {
      const next = current === "" ? line : `${current}\n${line}`;

      if (next.length <= limit) {
        current = next;
        continue;
      }

      parts.push(current);
      current = `${continued}\n${line}`;
    }

    if (current !== "") {
      parts.push(current);
    }

    return parts;
  }

  private static pieces(line: string, size: number): string[]
  {
    const pieces: string[] = [];

    for (let start = 0; start < line.length || pieces.length === 0; start += size) {
      pieces.push(line.slice(start, start + size));
    }

    return pieces;
  }
}
