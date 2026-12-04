import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { ContentOfferChannel } from "@/Application/Content/Models/ContentOfferChannel";
import type { GearServices } from "@/Application/Gear/Interfaces/GearServices";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { SoundGenerationPort } from "@/Application/Ports/Interfaces/SoundGenerationPort";
import type { ProjectStamp } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectStamp";
import type { SoundEffectAssets } from "@/Application/SoundEffects/Interfaces/SoundEffectAssets";
import type { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";

import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { MusicToolApplyOptions } from "../Interfaces/MusicToolApplyOptions";
import type { MusicToolCompilation } from "../Interfaces/MusicToolCompilation";
import type { MusicToolSetDependencies } from "../Interfaces/MusicToolSetDependencies";
import type { MusicToolSnapshot } from "../Interfaces/MusicToolSnapshot";
import type { SfxVariantSources } from "../Interfaces/SfxVariantSources";
import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";
import { AgentRevisionChain } from "./AgentRevisionChain";
import { MusicToolCompiler } from "./MusicToolCompiler";
import { MusicToolPlugins } from "./MusicToolPlugins";
import { MusicToolSongs } from "./MusicToolSongs";
import { NotAppliedReport } from "./NotAppliedReport";
import { ProjectOnlyBatch } from "./ProjectOnlyBatch";
import { RefusedBatch } from "./RefusedBatch";

export class MusicToolContext
{
  private readonly projectFiles: MusicToolSetDependencies["projectFiles"];
  private readonly analysis: AnalysisPort | undefined;
  private readonly content: (() => ContentLookup) | undefined;
  private readonly contentOffers: ContentOfferChannel | undefined;
  private readonly generation: SoundGenerationPort | undefined;
  readonly compiler: MusicToolCompiler;
  private readonly ownRevisions = new AgentRevisionChain();
  readonly plugins: MusicToolPlugins | undefined;
  readonly gear: GearServices | undefined;
  readonly soundEffects: SoundEffectLibrary | undefined;
  readonly songs: MusicToolSongs;
  readonly trackLoad: (() => ReadonlyMap<string, number>) | undefined;

  constructor(dependencies: MusicToolSetDependencies)
  {
    this.projectFiles = dependencies.projectFiles;
    this.analysis = dependencies.analysis;
    this.content = dependencies.content;
    this.contentOffers = dependencies.contentOffers;
    this.generation = dependencies.soundGeneration;
    this.compiler = new MusicToolCompiler(dependencies);
    this.plugins = dependencies.plugins === undefined ? undefined : new MusicToolPlugins(dependencies.plugins, dependencies.projectFiles);
    this.songs = new MusicToolSongs(dependencies.projectFiles, dependencies.songTags);
    this.gear = dependencies.gear;
    this.soundEffects = dependencies.soundEffects;
    this.trackLoad = dependencies.trackLoad;
  }

  snapshot(): MusicToolSnapshot
  {
    const song = this.projectFiles.currentSong();

    if (song === null) {
      return { ok: false, error: "No project is open." };
    }

    return { ok: true, score: song.score, revision: this.projectFiles.scores.revision };
  }

  project(): ProjectFile | null
  {
    return this.projectFiles.current();
  }

  projectId(): string | null
  {
    return this.projectFiles.current()?.id ?? null;
  }

  revision(): string | null
  {
    return this.projectFiles.current() === null ? null : this.projectFiles.scores.revision;
  }

  analysisPort(): AnalysisPort | undefined
  {
    return this.analysis;
  }

  offerPacksForStyle(styleCardId: string): void
  {
    this.contentOffers?.offerForStyle(styleCardId);
  }

  contentLibrary(): ContentLookup
  {
    return this.content?.() ?? ContentCatalog.EMPTY;
  }

  sfxSources(): SfxVariantSources
  {
    return { content: this.contentLibrary(), samples: this.projectFiles.assets.registeredSamples() };
  }

  soundEffectAssets(): SoundEffectAssets
  {
    return this.projectFiles.assets;
  }

  dependencyIds(): readonly string[]
  {
    return this.projectFiles.current()?.dependencies.map((dependency) => dependency.id) ?? [];
  }

  soundTexts(): ReadonlyMap<string, string>
  {
    return this.projectFiles.assets.soundTexts();
  }

  soundGeneration(): SoundGenerationPort | undefined
  {
    return this.contentLibrary().soundGenerationOn() ? this.generation : undefined;
  }

  assetEpoch(): number
  {
    return this.projectFiles.assets.epoch;
  }

  addGeneratedSample(name: string, bytes: Uint8Array, epoch: number): Promise<boolean>
  {
    return this.projectFiles.assets.addGeneratedSample(name, bytes, epoch);
  }

  setSound(name: string, text: string): void
  {
    this.projectFiles.assets.setSound(name, text);
  }

  mixedCompilation(signal?: AbortSignal, stamp?: ProjectStamp): Promise<MusicToolCompilation>
  {
    const snapshot = this.snapshot();

    return snapshot.ok ? this.compiler.mixed(snapshot.score, signal, stamp) : Promise.resolve(snapshot);
  }

  compilation(): MusicToolCompilation
  {
    const snapshot = this.snapshot();

    return snapshot.ok ? this.compiler.compile(snapshot.score) : snapshot;
  }

  automix(): AutoMixReport | null
  {
    const snapshot = this.snapshot();

    return snapshot.ok ? this.compiler.automix(snapshot.score) : null;
  }

  currentWarnings(): readonly string[]
  {
    const song = this.projectFiles.currentSong();

    return song === null ? [] : this.compiler.warnings(song.score);
  }

  apply(revision: string, commands: readonly ScoreCommand[], summary: string, options: MusicToolApplyOptions = {}): NoDawToolOutcome
  {
    const { details = {}, unchangedHint = "", projectEdit, keepValid = false, rejected = [] } = options;

    if (commands.length === 0 && projectEdit !== undefined) {
      return ProjectOnlyBatch.apply({ projectFiles: this.projectFiles, songs: this.songs }, { revision, summary, details, rejected }, projectEdit);
    }

    if (commands.length === 0) {
      return rejected.length > 0 ? { ok: false, error: `Nothing was applied: ${rejected.join("; ")}.` } : { ok: true, summary: `${summary}: nothing to change`, data: { revision } };
    }

    const before = this.projectFiles.currentSong()?.score ?? "";
    const soundsBefore = JSON.stringify(this.projectFiles.current()?.pluginSounds ?? []);
    const previousRevision = this.projectFiles.revision;
    const current = this.projectFiles.scores.settledRevision;
    const expectedRevision = this.ownRevisions.expected(revision, current);
    const outcome = this.projectFiles.applyScoreTransaction(commands, { source: "agent", expectedRevision, keepValid, ...(projectEdit === undefined ? {} : { projectEdit }) });

    if (outcome.ok) {
      this.ownRevisions.committed(current, outcome.revision);
      const after = this.projectFiles.currentSong()?.score ?? "";
      const beforeWarnings = this.compiler.warnings(before);
      const afterWarnings = this.compiler.warnings(after);
      const fresh = afterWarnings.filter((warning) => !beforeWarnings.includes(warning));

      const unchanged = after === before && JSON.stringify(this.projectFiles.current()?.pluginSounds ?? []) === soundsBefore;
      const changed = unchanged ? `no changes (already as requested)${unchangedHint === "" ? "" : `; ${unchangedHint}`}` : `${outcome.changed.length} changes`;

      const notApplied = [...rejected, ...NotAppliedReport.items(commands, outcome.skipped)];

      const summaryLine = `${summary} (${changed})${this.songs.where()}${fresh.length === 0 ? "" : ` · warning: ${fresh[0]}`}${
        NotAppliedReport.summary(notApplied, (outcome.skipped?.length ?? 0) + rejected.length, commands.length + rejected.length)
      }`;

      return {
        ok: true,
        summary: summaryLine,
        previousRevision,
        revision: this.projectFiles.revision,
        data: {
          revision: outcome.revision,
          changed: unchanged ? [] : outcome.changed,
          inactiveMacros: outcome.inactiveMacros,
          ...details,
          ...(fresh.length === 0 ? {} : { warnings: fresh }),
          ...(notApplied.length === 0 ? {} : { notApplied }),
        },
      };
    }

    const refused = RefusedBatch.outcome(outcome, commands, keepValid);

    return refused.ok || refused.conflict !== true ? refused : { ...refused, error: `${this.songs.otherSongNote(revision)}${refused.error}` };
  }

  replaceScore(text: string, revision: string, summary: string): NoDawToolOutcome
  {
    const project = this.projectFiles.current();
    const song = this.projectFiles.currentSong();

    if (project === null || song === null) {
      return { ok: false, error: "No project is open." };
    }

    if (!this.projectFiles.scores.matches(revision)) {
      return { ok: false, conflict: true, error: `${this.songs.otherSongNote(revision)}The song changed since you read it. Call get_song to read the current revision and retry.` };
    }

    const previousRevision = this.projectFiles.revision;

    this.projectFiles.update(ProjectSongEdits.withScore(project, song.id, text, new Date().toISOString()), summary, "agent-template");
    this.projectFiles.scores.agentReplaced(text);

    return {
      ok: true,
      summary: `${summary}${this.songs.where()}`,
      previousRevision,
      revision: this.projectFiles.revision,
      data: { revision: this.projectFiles.scores.revision, changed: ["score"] },
    };
  }
}
