export class AgentRevisionChain
{
  private chain: string[] = [];

  expected(read: string, current: string): string
  {
    const own = this.chain.includes(read) && this.chain[this.chain.length - 1] === current;

    return own ? current : read;
  }

  committed(before: string, after: string): void
  {
    if (this.chain[this.chain.length - 1] !== before) {
      this.chain = [before];
    }

    this.chain.push(after);
  }
}
