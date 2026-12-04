import type { RenderAheadPort } from "@/Application/Ports/Interfaces/RenderAheadPort";

import { RENDER_AHEAD_READY_ENTRIES } from "../Config/RenderAheadConfig";
import type { PreparedStems } from "../Interfaces/PreparedStems";
import type { RenderAheadTrack } from "../Interfaces/RenderAheadTrack";

export class RenderAheadRecall
{
  private readonly port: RenderAheadPort | null;
  private readonly project: () => string | null;
  private readonly asked = new Set<string>();

  constructor(port: RenderAheadPort | null, project: () => string | null = () => null)
  {
    this.port = port;
    this.project = project;
  }

  reset(): void
  {
    this.asked.clear();
  }

  async recall(tracks: readonly RenderAheadTrack[], stems: PreparedStems): Promise<boolean>
  {
    const keys = [...new Set(tracks.map((track) => track.request.key))].filter((key) => !this.asked.has(key));

    if (this.port === null || keys.length === 0) {
      return false;
    }

    if (this.asked.size + keys.length > RENDER_AHEAD_READY_ENTRIES) {
      this.asked.clear();
    }

    const stored = await this.port.storedRenderAhead(keys, this.project()).catch(() => null);

    if (stored === null) {
      return false;
    }

    const found = new Map(stored.map((entry) => [entry.key, entry.bounced]));
    let changed = false;

    for (const key of keys) {
      this.asked.add(key);
      changed = stems.adopt(key, found.get(key) ?? null) || changed;
    }

    return changed;
  }
}
