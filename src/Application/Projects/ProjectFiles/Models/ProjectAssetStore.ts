import type { ProjectSampleAsset } from "@/Application/Ports/Interfaces/ProjectSampleAsset";
import { SCORE_GEAR_ASSET_PATTERN } from "@/Domain/Music/Score/Config/ScorePatterns";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import { GENERATED_SAMPLE_PREFIX, MAX_PROJECT_SOUNDS, RETAINED_UNPLAYED_SAMPLES, RETAINED_UNUSED_GEAR } from "../../Config/ProjectAssetConfig";
import type { ProjectAssetsRequest } from "../Types/ProjectAssetsRequest";
import type { ProjectPluginAssets } from "../Types/ProjectPluginAssets";
import type { ProjectSampleRegistrar } from "../Types/ProjectSampleRegistrar";
import { GeneratedSampleRegistry } from "./GeneratedSampleRegistry";
import { GeneratedSampleRetention } from "./GeneratedSampleRetention";
import { PluginStateStore } from "./PluginStateStore";
import { ProjectTakeAssets } from "./ProjectTakeAssets";

export class ProjectAssetStore
{
  private readonly sounds = new Map<string, string>();
  private readonly samples = new Map<string, Uint8Array>();
  private readonly pinned = new Map<string, Uint8Array>();
  private readonly generated = new GeneratedSampleRegistry();
  readonly pluginStates = new PluginStateStore();
  private listener: (() => void) | null = null;
  readonly takeStems = new ProjectTakeAssets();
  private readonly retention: GeneratedSampleRetention;

  constructor(referencedBySongs: () => ReadonlySet<string> = () => new Set())
  {
    this.retention = new GeneratedSampleRetention(referencedBySongs);
  }

  onChange(listener: () => void): void
  {
    this.listener = listener;
  }

  setSampleRegistrar(registrar: ProjectSampleRegistrar | null): void
  {
    this.generated.setRegistrar(registrar);
  }

  get epoch(): number
  {
    return this.generated.epoch;
  }

  clear(): void
  {
    this.sounds.clear();
    this.samples.clear();
    this.pinned.clear();
    this.generated.reset();
    this.pluginStates.clear();
  }

  setSound(name: string, text: string): void
  {
    if (this.sounds.get(name) === text) {
      return;
    }

    if (!this.sounds.has(name) && this.sounds.size >= MAX_PROJECT_SOUNDS) {
      throw new Error(`The project holds ${this.sounds.size} sounds; the limit is ${MAX_PROJECT_SOUNDS}. Remove some or reuse an existing set.`);
    }

    this.sounds.set(name, text);
    this.trimGenerated();
    this.listener?.();
  }

  removeSound(name: string): void
  {
    if (this.sounds.delete(name)) {
      this.trimGenerated();
      this.listener?.();
    }
  }

  loadSounds(sounds: readonly { readonly name: string; readonly text: string }[]): void
  {
    this.sounds.clear();

    for (const sound of sounds) {
      this.sounds.set(sound.name, sound.text);
    }
  }

  soundTexts(): ReadonlyMap<string, string>
  {
    return this.sounds;
  }

  addSample(name: string, bytes: Uint8Array): void
  {
    this.samples.set(name, bytes);
    this.listener?.();
  }

  async addGeneratedSample(name: string, bytes: Uint8Array, epoch: number = this.epoch): Promise<boolean>
  {
    if (!name.startsWith(GENERATED_SAMPLE_PREFIX) || !name.endsWith(".wav")) {
      throw new Error(`generated samples are named ${GENERATED_SAMPLE_PREFIX}<name>.wav, not \`${name}\``);
    }

    if (!await this.generated.register([{ name, bytes }], epoch)) {
      return this.generated.unlessRefused(name);
    }

    this.samples.set(name, bytes);
    this.trimGenerated();
    this.listener?.();

    return true;
  }

  sample(name: string): Uint8Array | undefined
  {
    return this.samples.get(name);
  }

  registeredSamples(): ReadonlySet<string>
  {
    return this.generated.names();
  }

  refusedSamples(): ReadonlyMap<string, string>
  {
    return this.generated.refusals();
  }

  async addGearSample(name: string, bytes: Uint8Array, epoch: number = this.epoch): Promise<boolean>
  {
    if (!SCORE_GEAR_ASSET_PATTERN.test(name) || !await this.generated.register([{ name, bytes }], epoch)) {
      return false;
    }

    this.samples.set(name, bytes);
    this.listener?.();

    return true;
  }

  async loadSamples(samples: readonly ProjectSampleAsset[]): Promise<void>
  {
    const epoch = this.epoch;

    for (const sample of samples) {
      this.samples.set(sample.name, Base64Bytes.decode(sample.base64));
    }

    const generated = [...this.samples].filter(([name]) => name.startsWith(GENERATED_SAMPLE_PREFIX) || SCORE_GEAR_ASSET_PATTERN.test(name)).map(([name, bytes]) => ({ name, bytes }));

    await this.generated.register(generated, epoch);
  }

  addPinnedRender(name: string, wav: Uint8Array): void
  {
    if (!name.toLowerCase().endsWith(".wav")) {
      throw new Error("pinned renders must be .wav files");
    }

    this.pinned.set(name, wav);
    this.listener?.();
  }

  hasPinnedRender(name: string): boolean
  {
    return this.pinned.has(name);
  }

  get pinnedNames(): readonly string[]
  {
    return [...this.pinned.keys()];
  }

  toRequest(referenced: ReadonlySet<string> = new Set(), plugins: ProjectPluginAssets = ProjectAssetStore.NO_PLUGINS): ProjectAssetsRequest | undefined
  {
    return this.frozenRequest(() => referenced, true, plugins)();
  }

  // Entries are fixed now so a project switch before the debounced write cannot leak the next project's assets.
  recoveryRequest(referenced: () => ReadonlySet<string>, plugins: ProjectPluginAssets = ProjectAssetStore.NO_PLUGINS): () => ProjectAssetsRequest | undefined
  {
    return this.frozenRequest(referenced, false, { states: plugins.states, frozen: [] });
  }

  private static readonly NO_PLUGINS: ProjectPluginAssets = { states: new Set(), frozen: [] };

  private frozenRequest(referenced: () => ReadonlySet<string>, withPinned: boolean, plugins: ProjectPluginAssets): () => ProjectAssetsRequest | undefined
  {
    const played = GeneratedSampleRetention.played(this.sounds.values());
    const sounds = [...this.sounds];
    const held = [...this.samples];
    const pinned = withPinned ? [...this.pinned] : [];
    const states = this.pluginStates.request(plugins.states);

    return () => {
      const kept = referenced();
      const samples = held.filter(([name]) => GeneratedSampleRetention.kept(name, kept, played));

      if (sounds.length === 0 && samples.length === 0 && pinned.length === 0 && states.length === 0 && plugins.frozen.length === 0) {
        return undefined;
      }

      return {
        sounds: sounds.map(([name, text]) => ({ name, text })),
        samples: samples.map(([name, bytes]) => ({ name, base64: Base64Bytes.encode(bytes) })),
        pinned: pinned.map(([name, bytes]) => ({ name, base64: Base64Bytes.encode(bytes) })),
        pluginStates: states,
        frozen: plugins.frozen,
      };
    };
  }

  trimGear(inUse: ReadonlySet<string>, keep: string): void
  {
    const unused = [...this.samples.keys()].filter((name) => name !== keep && SCORE_GEAR_ASSET_PATTERN.test(name) && !inUse.has(name));
    const dropped = unused.slice(0, Math.max(0, unused.length - RETAINED_UNUSED_GEAR));

    dropped.forEach((name) => this.samples.delete(name));
    this.generated.release(dropped);
  }

  private trimGenerated(): void
  {
    const unplayed = this.retention.unplayed(this.samples.keys(), this.sounds.values());
    const dropped = unplayed.slice(0, Math.max(0, unplayed.length - RETAINED_UNPLAYED_SAMPLES));

    for (const name of dropped) {
      this.samples.delete(name);
    }

    this.generated.release(dropped);
  }
}
