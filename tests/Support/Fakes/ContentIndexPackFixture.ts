import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";

export function contentIndexPackFixture(overrides: Partial<ContentIndexPack> = {}): ContentIndexPack
{
  const id = overrides.id ?? "indexed-sax";

  return {
    id,
    name: "Indexed Saxophones",
    version: "1.0",
    revision: "a".repeat(64),
    tier: "recommended",
    summary: "Recorded saxophones.",
    license: { id: "CC-BY-4.0", author: "Tester", source: "https://example.com/sax" },
    installedBytes: 120 * 1024 * 1024,
    instruments: [{ id: `${id}/tenor`, name: "Tenor saxophone", roles: ["lead"], tags: ["saxophone", "jazz"], description: "Recorded tenor saxophone." }],
    parts: [{ url: "https://example.com/sax.zip", bytes: 100 * 1024 * 1024, sha256: "b".repeat(64) }],
    ...overrides,
  };
}
