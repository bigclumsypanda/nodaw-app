import { TAKE_PLAYER_KEPT_BUFFERS } from "./Config/TakeAudioPlayerConfig";

export class TakeAudioPlayer
{
  private context: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private readonly buffers = new Map<string, Promise<AudioBuffer>>();
  private readonly listeners = new Set<() => void>();
  private startedAt = 0;
  private offset = 0;
  private generation = 0;
  private current: string | null = null;

  get playing(): boolean
  {
    return this.source !== null;
  }

  position(): number
  {
    return this.source === null || this.context === null ? this.offset : this.offset + this.context.currentTime - this.startedAt;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  async play(key: string, load: () => Promise<Uint8Array>, from?: number): Promise<void>
  {
    const generation = ++this.generation;
    const start = from ?? this.position();
    const context = this.ensureContext();
    const buffer = await this.buffer(key, load, context);

    if (generation !== this.generation) {
      return;
    }

    this.halt();
    await context.resume();

    if (generation !== this.generation) {
      return;
    }

    const source = context.createBufferSource();

    source.buffer = buffer;
    source.connect(context.destination);

    source.onended = () => {
      if (this.source !== source) {
        return;
      }

      source.disconnect();
      this.source = null;
      this.offset = 0;
      this.emit();
    };

    this.offset = Math.min(Math.max(0, start), buffer.duration);
    this.startedAt = context.currentTime;
    this.current = key;
    source.start(0, this.offset);
    this.source = source;
    this.emit();
  }

  pause(): void
  {
    this.generation += 1;
    this.offset = this.position();
    this.halt();
    this.emit();
  }

  async seek(seconds: number, load: () => Promise<Uint8Array>): Promise<void>
  {
    if (this.source === null || this.current === null) {
      this.offset = Math.max(0, seconds);
      this.emit();

      return;
    }

    await this.play(this.current, load, seconds);
  }

  dispose(): void
  {
    this.generation += 1;
    this.halt();
    this.buffers.clear();
    void this.context?.close().catch(() => undefined);
    this.context = null;
  }

  private buffer(key: string, load: () => Promise<Uint8Array>, context: AudioContext): Promise<AudioBuffer>
  {
    const held = this.buffers.get(key);

    if (held !== undefined) {
      this.buffers.delete(key);
      this.buffers.set(key, held);

      return held;
    }

    const work = load().then((bytes) => context.decodeAudioData(bytes.slice().buffer));

    work.catch(() => this.buffers.delete(key));
    this.buffers.set(key, work);

    const oldest = this.buffers.keys().next();

    if (this.buffers.size > TAKE_PLAYER_KEPT_BUFFERS && oldest.done !== true) {
      this.buffers.delete(oldest.value);
    }

    return work;
  }

  private halt(): void
  {
    const source = this.source;

    this.source = null;

    if (source !== null) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
  }

  private emit(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private ensureContext(): AudioContext
  {
    this.context ??= new AudioContext();

    return this.context;
  }
}
