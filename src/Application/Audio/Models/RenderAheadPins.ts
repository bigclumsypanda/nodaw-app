import type { RenderAheadPort } from "@/Application/Ports/Interfaces/RenderAheadPort";

import type { RenderAheadTrack } from "../Interfaces/RenderAheadTrack";

export class RenderAheadPins
{
  private readonly port: RenderAheadPort | null;
  private readonly project: () => string | null;
  private pinned = "";

  constructor(port: RenderAheadPort | null, project: () => string | null)
  {
    this.port = port;
    this.project = project;
  }

  pin(tracks: readonly RenderAheadTrack[]): void
  {
    if (tracks.length === 0) {
      return;
    }

    const keys = tracks.flatMap((track) => [track.request.key, ...track.request.regions.map((region) => region.key)]);
    const signature = keys.join(",");

    if (signature !== this.pinned) {
      this.pinned = signature;
      void this.port?.pinRenderAhead(keys, this.project()).catch(() => undefined);
    }
  }
}
