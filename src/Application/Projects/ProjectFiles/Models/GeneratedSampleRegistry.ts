import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import type { ProjectSampleRegistrar } from "../Types/ProjectSampleRegistrar";

export class GeneratedSampleRegistry
{
  private readonly held = new Set<string>();
  private readonly refused = new Map<string, string>();
  private registrar: ProjectSampleRegistrar | null = null;
  private current = 0;

  setRegistrar(registrar: ProjectSampleRegistrar | null): void
  {
    this.registrar = registrar;
  }

  get epoch(): number
  {
    return this.current;
  }

  names(): ReadonlySet<string>
  {
    return this.held;
  }

  unlessRefused(name: string): false
  {
    const reason = this.refused.get(name);

    if (reason !== undefined) {
      throw new Error(`the engine refused \`${name}\`: ${reason}`);
    }

    return false;
  }

  refusals(): ReadonlyMap<string, string>
  {
    return this.refused;
  }

  async register(samples: readonly { readonly name: string; readonly bytes: Uint8Array }[], epoch: number): Promise<boolean>
  {
    const pending = samples.filter((sample) => !this.held.has(sample.name));

    if (epoch !== this.current) {
      return false;
    }

    const refused = pending.length > 0 && this.registrar !== null ? await this.registrar.register(pending.map((sample) => ({ name: sample.name, base64: Base64Bytes.encode(sample.bytes) }))) : [];

    if (epoch !== this.current) {
      this.releaseFromEngine(pending.map((sample) => sample.name));

      return false;
    }

    for (const sample of pending) {
      const refusal = refused.find((entry) => entry.name === sample.name);

      if (refusal === undefined) {
        this.held.add(sample.name);
        this.refused.delete(sample.name);
      } else {
        this.refused.set(sample.name, refusal.reason);
      }
    }

    return refused.length === 0;
  }

  release(names: readonly string[]): void
  {
    for (const name of names) {
      this.held.delete(name);
    }

    this.releaseFromEngine(names);
  }

  reset(): void
  {
    this.release([...this.held]);
    this.refused.clear();
    this.current += 1;
  }

  private releaseFromEngine(names: readonly string[]): void
  {
    if (names.length > 0) {
      void this.registrar?.release(names).catch(() => undefined);
    }
  }
}
