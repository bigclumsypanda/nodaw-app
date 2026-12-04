export class HashLane
{
  private state: number;

  constructor(seed: number)
  {
    this.state = seed >>> 0;
  }

  number(value: number): void
  {
    const remaining = Math.abs(Math.trunc(value)) >>> 0;

    for (let shift = 0; shift < 32; shift += 8) {
      this.state = Math.imul(this.state ^ ((remaining >>> shift) & 0xff), 0x01000193);
    }
  }

  string(value: string): void
  {
    for (let index = 0; index < value.length; index += 1) {
      this.state = Math.imul(this.state ^ value.charCodeAt(index), 0x01000193);
    }
  }

  hex(): string
  {
    return (this.state >>> 0).toString(16).padStart(8, "0");
  }
}
