export class Utf8Text
{
  static byteLength(value: string): number
  {
    return new TextEncoder().encode(value).length;
  }

  static truncateToBytes(value: string, maxBytes: number): string
  {
    const bytes = new TextEncoder().encode(value);

    if (bytes.length <= maxBytes) {
      return value;
    }

    let end = maxBytes;

    while (end > 0 && (bytes[end]! & 0xc0) === 0x80) {
      end -= 1;
    }

    return new TextDecoder().decode(bytes.slice(0, end));
  }
}
