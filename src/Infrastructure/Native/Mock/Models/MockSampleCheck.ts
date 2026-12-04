export class MockSampleCheck
{
  static refusal(name: string, bytes: Uint8Array): string | null
  {
    if (!name.startsWith("amp-") && !name.startsWith("cab-")) {
      return null;
    }

    if (name.endsWith(".nam")) {
      return MockSampleCheck.capture(bytes);
    }

    const riff = String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WAVE";

    return riff ? null : "not a WAV file";
  }

  private static capture(bytes: Uint8Array): string | null
  {
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
      const fields = typeof parsed === "object" && parsed !== null && "architecture" in parsed && "weights" in parsed;

      return fields ? null : "not a NAM capture";
    } catch {
      return "not a NAM capture";
    }
  }
}
