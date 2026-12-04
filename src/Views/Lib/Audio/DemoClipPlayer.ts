import type { DemoClipRequest } from "./DemoClipRequest";

// Decoded with Web Audio, so the content security policy needs no media-src exception.
export class DemoClipPlayer
{
  private context: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;

  async play(request: DemoClipRequest): Promise<void>
  {
    if (!request.isCurrent()) {
      return;
    }

    const context = this.ensureContext();
    const bytes = Uint8Array.from(atob(request.base64), (character) => character.charCodeAt(0));
    const buffer = await context.decodeAudioData(bytes.buffer);

    if (!request.isCurrent()) {
      return;
    }

    this.stop();

    await context.resume();

    if (!request.isCurrent()) {
      return;
    }

    const source = context.createBufferSource();

    source.buffer = buffer;
    source.connect(context.destination);

    source.onended = () => {
      source.disconnect();

      if (this.source === source) {
        this.source = null;
      }

      request.onEnded();
    };

    source.start();
    this.source = source;
  }

  stop(): void
  {
    const source = this.source;

    this.source = null;

    if (source !== null) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
  }

  dispose(): void
  {
    this.stop();
    void this.context?.close().catch(() => undefined);
    this.context = null;
  }

  private ensureContext(): AudioContext
  {
    this.context ??= new AudioContext();

    return this.context;
  }
}
