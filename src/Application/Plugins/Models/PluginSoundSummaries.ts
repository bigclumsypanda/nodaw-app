import type { PluginParameterEditor } from "./PluginParameterEditor";

export class PluginSoundSummaries
{
  private static readonly CONTROLS = 2;
  private static readonly KEPT = 256;
  private readonly editor: Pick<PluginParameterEditor, "details" | "revision">;
  private readonly summaries = new Map<string, string | null>();
  private readonly listeners = new Set<() => void>();
  private queue: Promise<void> = Promise.resolve();

  constructor(editor: Pick<PluginParameterEditor, "details" | "revision">)
  {
    this.editor = editor;
  }

  get(reference: string): string | null
  {
    return this.summaries.get(this.key(reference)) ?? null;
  }

  request(reference: string): void
  {
    const key = this.key(reference);

    if (this.summaries.has(key)) {
      return;
    }

    this.summaries.set(key, null);
    this.queue = this.queue.then(() => this.load(reference, key));
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  private async load(reference: string, key: string): Promise<void>
  {
    const summary = await this.summarize(reference);

    this.summaries.delete(key);
    this.summaries.set(key, summary);

    for (const old of [...this.summaries.keys()].slice(0, Math.max(0, this.summaries.size - PluginSoundSummaries.KEPT))) {
      this.summaries.delete(old);
    }

    for (const listener of this.listeners) {
      listener();
    }
  }

  private async summarize(reference: string): Promise<string | null>
  {
    try {
      const details = await this.editor.details(reference);
      const main = details.params.filter((param) => param.main).slice(0, PluginSoundSummaries.CONTROLS);

      return main.length === 0 ? null : main.map((param) => `${param.name} ${param.text ?? String(Math.round(param.value * 100) / 100)}`).join(" · ");
    } catch {
      return null;
    }
  }

  private key(reference: string): string
  {
    return `${reference}\u0000${this.editor.revision(reference)}`;
  }
}
