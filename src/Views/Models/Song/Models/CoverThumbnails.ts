import type { WorkspaceFilePort } from "@/Application/Ports/Interfaces/WorkspaceFilePort";

import type { CoverThumbnailUrl } from "../Interfaces/CoverThumbnailUrl";

export class CoverThumbnails
{
  private readonly port: Pick<WorkspaceFilePort, "coverThumbnail">;
  private readonly made = new Map<string, Promise<CoverThumbnailUrl>>();
  private readonly ready = new Map<string, CoverThumbnailUrl>();
  private disposed = false;

  constructor(port: Pick<WorkspaceFilePort, "coverThumbnail">)
  {
    this.port = port;
  }

  peek(sha256: string, edge: number): CoverThumbnailUrl | undefined
  {
    return this.ready.get(CoverThumbnails.key(sha256, edge));
  }

  get(sha256: string, edge: number): Promise<CoverThumbnailUrl>
  {
    const key = CoverThumbnails.key(sha256, edge);
    const known = this.made.get(key);

    if (known !== undefined) {
      return known;
    }

    const making = this.port.coverThumbnail(sha256, edge).then((thumbnail) => {
      const url = { url: URL.createObjectURL(new Blob([thumbnail.bytes.slice().buffer], { type: thumbnail.mediaType })), width: thumbnail.width, height: thumbnail.height };

      if (this.disposed) {
        URL.revokeObjectURL(url.url);
      } else {
        this.ready.set(key, url);
      }

      return url;
    });

    making.catch(() => this.made.delete(key));
    this.made.set(key, making);

    return making;
  }

  dispose(): void
  {
    this.disposed = true;

    for (const thumbnail of this.ready.values()) {
      URL.revokeObjectURL(thumbnail.url);
    }

    this.ready.clear();
    this.made.clear();
  }

  private static key(sha256: string, edge: number): string
  {
    return `${sha256}@${edge}`;
  }
}
