import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";

export function contentPackFixture(overrides: Partial<ContentPackSummary> = {}): ContentPackSummary
{
  return {
    id: "salamander",
    name: "Salamander Grand Piano V3",
    version: "3.0.0",
    revision: null,
    hash: "f".repeat(64),
    license: { id: "CC-BY-3.0", author: "Alexander Holm", source: "https://example.com/salamander" },
    instruments: [
      {
        id: "salamander/grand",
        name: "Salamander Grand Piano",
        path: "Salamander Grand Piano V3.sfz",
        roles: ["keys"],
        tags: ["piano"],
        description: "Grand piano.",
        gainDb: 0,
      },
    ],
    models: [],
    gear: [],
    fileCount: 642,
    bytesTotal: 700 * 1024 * 1024,
    path: "/content/salamander",
    error: null,
    warnings: [],
    origin: null,
    library: null,
    ...overrides,
  };
}
