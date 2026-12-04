import type { FreePluginEntry } from "@/Application/Ports/Interfaces/FreePluginEntry";

export function freePluginEntryFixture(overrides: Partial<FreePluginEntry> = {}): FreePluginEntry
{
  return {
    id: "fixture-reverb",
    name: "Fixture Reverb",
    vendor: "Someone",
    version: "2.0",
    kind: "effect",
    about: "A reverb.",
    licence: "GPL-3.0",
    licenceUrl: null,
    homepage: "https://example.org/reverb",
    bytes: 2_000_000,
    installed: null,
    compatible: true,
    ...overrides,
  };
}
