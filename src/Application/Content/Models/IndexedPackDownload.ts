import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";

export class IndexedPackDownload
{
  static bytes(pack: ContentIndexPack): number
  {
    const files = pack.manifest?.files ?? pack.parts;

    return files.reduce((total, file) => total + file.bytes, 0);
  }
}
