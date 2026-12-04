import { PROJECT_LIMITS } from "@/Domain/Project/Config/ProjectLimits";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import type { PluginStateRegistrar } from "../Types/PluginStateRegistrar";
import type { ProjectBinaryAssetRequest } from "../Types/ProjectAssetsRequest";

export class PluginStateStore
{
  private static readonly SHA256 = /^[0-9a-f]{64}$/u;
  private readonly states = new Map<string, Uint8Array>();
  private registrar: PluginStateRegistrar | null = null;

  setRegistrar(registrar: PluginStateRegistrar | null): void
  {
    this.registrar = registrar;
  }

  clear(): void
  {
    this.states.clear();
    this.registrar?.register([], true).catch((error: unknown) => console.warn("[nodaw] plugin state release failed", error));
  }

  has(sha256: string): boolean
  {
    return this.states.has(sha256);
  }

  get(sha256: string): Uint8Array | undefined
  {
    return this.states.get(sha256);
  }

  async add(sha256: string, bytes: Uint8Array): Promise<void>
  {
    if (!PluginStateStore.SHA256.test(sha256)) {
      throw new Error(`plugin state hash \`${sha256}\` is not a SHA-256`);
    }

    if (bytes.length > PROJECT_LIMITS.maxPluginStateBytes) {
      throw new Error(`a plugin state is at most ${PROJECT_LIMITS.maxPluginStateBytes} bytes`);
    }

    if (this.states.has(sha256)) {
      return;
    }

    this.states.set(sha256, bytes);
    await this.registrar?.register([{ sha256, base64: Base64Bytes.encode(bytes) }], false);
  }

  async load(states: readonly ProjectBinaryAssetRequest[]): Promise<void>
  {
    const loaded = states.map((state) => ({ sha256: state.name.replace(/\.state$/u, ""), base64: state.base64 }));

    for (const state of loaded) {
      this.states.set(state.sha256, Base64Bytes.decode(state.base64));
    }

    if (loaded.length > 0) {
      await this.registrar?.register(loaded, false);
    }
  }

  request(referenced: ReadonlySet<string>): ProjectBinaryAssetRequest[]
  {
    return [...referenced].map((sha256) => {
      const bytes = this.states.get(sha256);

      if (bytes === undefined) {
        throw new Error(`plugin state ${sha256} is referenced but not held`);
      }

      return { name: `${sha256}.state`, base64: Base64Bytes.encode(bytes) };
    });
  }
}
