import { PluginNodes } from "@/Application/Audio/Models/PluginNodes";
import type { PluginHostEvent } from "@/Application/Ports/Interfaces/PluginHostEvent";
import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectStampGuard } from "@/Application/Projects/ProjectFiles/Models/ProjectStampGuard";
import { SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import { FxChainTarget } from "@/Domain/Music/Score/Models/FxChainTarget";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { FxSlotDef, TrackDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import type { PluginEditorTarget } from "../Interfaces/PluginEditorTarget";
import type { PluginLiveTracks } from "../Interfaces/PluginLiveTracks";

export class PluginEditorSessions
{
  private readonly host: Pick<PluginHostPort, "openPluginEditor" | "closePluginEditor" | "capturePluginLive">;
  private readonly projectFiles: ProjectFileService;
  private readonly quietMs: number;
  private readonly open = new Set<string>();
  private readonly pending = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<() => void>();
  private captures: Promise<void> = Promise.resolve();
  private liveTracks: PluginLiveTracks | null = null;

  constructor(host: Pick<PluginHostPort, "openPluginEditor" | "closePluginEditor" | "capturePluginLive">, projectFiles: ProjectFileService, quietMs = 500)
  {
    this.host = host;
    this.projectFiles = projectFiles;
    this.quietMs = quietMs;
  }

  setLiveTracks(liveTracks: PluginLiveTracks | null): void
  {
    this.liveTracks = liveTracks;
  }

  static node({ track, target }: PluginEditorTarget): string
  {
    return target === "sound" ? PluginNodes.owner(track) : PluginNodes.insert(track, target);
  }

  isOpen(target: PluginEditorTarget): boolean
  {
    return this.open.has(PluginEditorSessions.node(target));
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  async openEditor(target: PluginEditorTarget, title: string): Promise<boolean>
  {
    if (FxChainTarget.of(target.track)?.kind === "track") {
      await this.liveTracks?.keepLive(target.track, true);
    }

    const floating = await this.host.openPluginEditor(PluginEditorSessions.node(target), title);

    this.open.add(PluginEditorSessions.node(target));
    this.notify();

    return floating;
  }

  async closeEditor(target: PluginEditorTarget): Promise<void>
  {
    const node = PluginEditorSessions.node(target);

    await this.flush(node, this.open.has(node));
    await this.host.closePluginEditor(node);
    this.closed(node);
  }

  handle(event: PluginHostEvent): void
  {
    if (event.kind === "edited" && this.open.has(event.node)) {
      this.schedule(event.node);
    }

    if (event.kind === "editorClosed") {
      void this.flush(event.node, this.open.has(event.node)).finally(() => this.closed(event.node));
    }
  }

  async settle(): Promise<void>
  {
    await Promise.all([...this.pending.keys()].map((node) => this.flush(node)));
    await this.captures;
  }

  private schedule(node: string): void
  {
    clearTimeout(this.pending.get(node));
    this.pending.set(node, setTimeout(() => void this.flush(node), this.quietMs));
  }

  private flush(node: string, closing = false): Promise<void>
  {
    const timer = this.pending.get(node);

    if (timer === undefined && !closing) {
      return this.captures;
    }

    clearTimeout(timer);
    this.pending.delete(node);
    this.captures = this.captures.then(() => this.capture(node, closing)).catch((error: unknown) => console.warn(`[nodaw] could not capture the plugin editor of ${node}`, error));

    return this.captures;
  }

  private async capture(node: string, closing: boolean): Promise<void>
  {
    if (this.projectFiles.current() === null) {
      return;
    }

    const stamp = ProjectStampGuard.stamp(this.projectFiles);
    const captured = await this.host.capturePluginLive(node, closing);

    if (!ProjectStampGuard.isCurrent(this.projectFiles, stamp)) {
      return;
    }

    const project = this.projectFiles.get();
    const sound = PluginEditorSessions.soundOf(node, this.projectFiles.activeSong().score, project.pluginSounds);
    const nothing = captured.changed.length === 0 && captured.stateSha256 === null;

    if (sound === undefined || nothing) {
      return;
    }

    if (captured.stateSha256 !== null && captured.stateBase64 !== null) {
      await this.projectFiles.assets.pluginStates.add(captured.stateSha256, Base64Bytes.decode(captured.stateBase64));
    }

    const values = new Map(captured.params.map((param) => [param.id, param.value]));
    const parametersOnly = sound.stateSha256 === null && captured.stateSha256 === null;
    const params: Record<string, number> = parametersOnly ? Object.fromEntries(values.entries()) : { ...sound.params };

    for (const id of parametersOnly ? [] : captured.changed) {
      const value = values.get(id);

      if (value !== undefined) {
        params[String(id)] = value;
      }
    }

    const edited: ProjectPluginSound = { ...sound, params, stateSha256: captured.stateSha256 ?? sound.stateSha256 };
    const current = this.projectFiles.get();
    const pluginSounds = current.pluginSounds.map((entry) => (entry.slug === sound.slug && entry.name === sound.name ? edited : entry));

    this.projectFiles.update({ ...current, pluginSounds }, `plugin editor ${sound.slug}/${sound.name}`, "plugin-sound");
  }

  private static soundOf(node: string, score: string, sounds: readonly ProjectPluginSound[]): ProjectPluginSound | undefined
  {
    const { target = "", insert = null } = PluginNodes.parse(node) ?? {};
    const parsed = ScoreParser.parse({ text: score });
    const entry = parsed.tracks.find((candidate) => candidate.name === target);
    const slot = insert?.startsWith("fx") === true ? parsed.effects.find((chain) => chain.target === target)?.slots[Number(insert.slice(2))] : undefined;
    const reference = SCORE_PLUGIN_SOUND_REFERENCE.exec(PluginEditorSessions.played(insert ?? undefined, entry, slot) ?? "");

    return reference === null ? undefined : sounds.find((sound) => sound.slug === reference[1] && sound.name === reference[2]);
  }

  private static played(insert: string | undefined, entry: TrackDef | undefined, slot: FxSlotDef | undefined): string | undefined
  {
    if (insert === undefined) {
      return entry?.sound ?? undefined;
    }

    if (insert === "chain") {
      return entry?.chain ?? undefined;
    }

    return slot?.kind === "plugin" ? `plugin/${slot.arg ?? ""}` : undefined;
  }

  private closed(node: string): void
  {
    if (!this.open.delete(node)) {
      return;
    }

    const track = PluginNodes.parse(node)?.target;
    const prepared = track !== undefined && FxChainTarget.of(track)?.kind === "track";
    const stillOpen = [...this.open].some((other) => PluginNodes.parse(other)?.target === track);

    if (prepared && !stillOpen) {
      void this.liveTracks?.keepLive(track, false).catch(() => undefined);
    }

    this.notify();
  }

  private notify(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
