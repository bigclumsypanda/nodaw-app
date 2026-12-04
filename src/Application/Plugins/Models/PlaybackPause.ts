export class PlaybackPause
{
  private playing = false;
  private readonly waiting: (() => void)[] = [];

  set(playing: boolean): void
  {
    this.playing = playing;

    if (!playing) {
      this.release();
    }
  }

  async wait(stopped: () => boolean): Promise<void>
  {
    while (this.playing && !stopped()) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
  }

  release(): void
  {
    for (const resume of this.waiting.splice(0)) {
      resume();
    }
  }
}
