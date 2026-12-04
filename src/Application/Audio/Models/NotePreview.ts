import type { EnginePort } from "@/Application/Ports/Interfaces/EnginePort";

import { NOTE_PREVIEW_IDS, NOTE_PREVIEW_MS } from "../Config/NotePreviewConfig";

export class NotePreview
{
  private readonly engine: Pick<EnginePort, "playbackPreviewNote">;
  private nextId = 0;

  constructor(engine: Pick<EnginePort, "playbackPreviewNote">)
  {
    this.engine = engine;
  }

  play(track: string, pitch: number, velocity: number): void
  {
    const id = this.nextId;
    const note = { track, pitch, velocity, id };

    this.nextId = (this.nextId + 1) % NOTE_PREVIEW_IDS;

    void this.engine
      .playbackPreviewNote({ ...note, on: true })
      .then(() => {
        setTimeout(() => {
          void this.engine.playbackPreviewNote({ ...note, on: false }).catch(() => undefined);
        }, NOTE_PREVIEW_MS);
      })
      .catch(() => undefined);
  }
}
