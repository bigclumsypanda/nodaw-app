import type { GearEntry } from "@/Application/Ports/Interfaces/GearLibraryPort";

export function gearEntry(kind: "amp" | "cab", path: string, extra: Partial<GearEntry> = {}): GearEntry
{
  const name = path.split("/").at(-1)?.replace(/\.(nam|wav)$/u, "") ?? path;

  const sha256 = [...path].reduce((hash, char) => (Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0), 0x811c9dc5).toString(16).padStart(8, "0").repeat(8);

  return { kind, path, name, folder: path.slice(0, path.lastIndexOf("/")), bytes: 10, sha256, ...extra };
}
