import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";
import type { ProjectFilePort } from "@/Application/Ports/Interfaces/ProjectFilePort";
import type { ProjectRecoveryPort } from "@/Application/Ports/Interfaces/ProjectRecoveryPort";
import type { ProjectRecoveryService } from "@/Application/Projects/Recovery/Interfaces/ProjectRecoveryService";
import { ProjectRecoveryServiceFactory } from "@/Application/Projects/Recovery/Models/ProjectRecoveryServiceFactory";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { ProjectMetadataHistory } from "@/Domain/Project/Models/ProjectMetadataHistory";
import { ProjectSongError } from "@/Domain/Project/Models/ProjectSongError";
import { ProjectSongs } from "@/Domain/Project/Models/ProjectSongs";
import type { ScoreTransactionOptions } from "@/Domain/Transactions/Interfaces/ScoreTransactionOptions";
import type { ScoreCommand, ScoreTransactionOutcome } from "@/Domain/Transactions/Types/ScoreCommand";
import type { ProjectSongHost } from "../Interfaces/ProjectSongHost";
import type { PersistenceStatus } from "../Types/PersistenceStatus";
import { ProjectAssetStore } from "./ProjectAssetStore";

import { ProjectAutosaveCoordinator } from "./ProjectAutosaveCoordinator";
import { ProjectContentLocks } from "./ProjectContentLocks";
import { ProjectEditLock } from "./ProjectEditLock";
import { ProjectFilePersistence } from "./ProjectFilePersistence";
import { ProjectFileSerializer } from "./ProjectFileSerializer";
import { ProjectPluginAssetsBuilder } from "./ProjectPluginAssetsBuilder";
import { ProjectPluginLocks } from "./ProjectPluginLocks";
import { ProjectReferenceAssets } from "./ProjectReferenceAssets";
import { ProjectScoreDocument } from "./ProjectScoreDocument";
import { ProjectSongFocus } from "./ProjectSongFocus";
import { ProjectSongService } from "./ProjectSongService";

export class ProjectFileService implements ProjectSongHost
{
  private readonly port: ProjectFilePort;
  private readonly recovery: ProjectRecoveryService;
  private readonly persistence = new ProjectFilePersistence();
  private readonly autosave: ProjectAutosaveCoordinator;
  private readonly listeners = new Set<() => void>();
  private project: ProjectFile | null = null;
  private songId: string | null = null;
  private readonly history = new ProjectMetadataHistory();
  private currentRevision = 0;
  private readonly contentLocks = new ProjectContentLocks();
  private readonly pluginLocks = new ProjectPluginLocks();
  readonly assets = new ProjectAssetStore(() => (this.project === null ? new Set() : ProjectReferenceAssets.referencedBy(this.project)));
  readonly scores: ProjectScoreDocument;
  readonly songs: ProjectSongService;
  readonly editLock = new ProjectEditLock();

  constructor(port: ProjectFilePort, recovery: ProjectRecoveryPort)
  {
    this.port = port;
    this.recovery = ProjectRecoveryServiceFactory.create(recovery);
    this.scores = new ProjectScoreDocument(() => this.get(), () => this.activeSong().id, (next, summary, scope) => this.update(next, summary, scope));
    this.songs = new ProjectSongService(this);

    this.autosave = new ProjectAutosaveCoordinator({
      currentRevision: () => this.currentRevision,
      persistedRevision: () => this.persistence.persistedRevision,
      canonicalPath: () => this.persistence.canonicalPath,
      saveRevision: () => this.saveProject(),
      onSettled: () => this.emit(),
    });

    this.assets.onChange(() => {
      if (this.project !== null) {
        this.commit(this.project);
      }
    });
  }

  current(): ProjectFile | null
  {
    return this.project;
  }

  get(): ProjectFile
  {
    if (this.project === null) {
      throw new Error("no project is open");
    }

    return this.project;
  }

  currentSong(): ProjectSong | null
  {
    const project = this.project;

    return project === null || this.songId === null ? null : (ProjectSongs.find(project, this.songId) ?? null);
  }

  activeSong(): ProjectSong
  {
    const song = this.currentSong();

    if (song === null) {
      throw new Error("no project is open");
    }

    return song;
  }

  activateSong(id: string): void
  {
    const song = ProjectSongs.find(this.get(), id);

    if (song === undefined) {
      throw new ProjectSongError(`No song \`${id}\` in this project.`);
    }

    if (song.id !== this.songId) {
      this.songId = song.id;
      this.emit();
    }
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  createProject(name?: string): ProjectFile
  {
    const project = ProjectFileFactory.create({ name });
    ProjectFileSerializer.assertRoundTrips(project);
    this.assets.clear();
    this.persistence.resetForNew();
    this.replace(project, 1);
    this.scheduleRecovery();

    return this.get();
  }

  async openProject(path: string): Promise<ProjectFile>
  {
    const opened = await this.port.openProjectFile(path);
    ProjectFileSerializer.assertRoundTrips(opened.project);
    this.assets.clear();
    this.assets.loadSounds(opened.sounds);
    await this.assets.loadSamples(opened.samples);
    await this.assets.pluginStates.load(opened.pluginStates);
    this.persistence.resetForOpen(opened.path, opened.fingerprint, 0);
    this.replace(opened.project, 0);

    return opened.project;
  }

  update(next: ProjectFile, _summary: string, _scope: string): void
  {
    const current = this.get();

    if (current.id !== next.id) {
      throw new Error("project metadata updates must preserve identity");
    }

    const reconciled = this.pluginLocks.reconcile(this.contentLocks.reconcile(next));

    ProjectFileSerializer.assertRoundTrips(reconciled);
    this.history.record(current);
    this.commit(reconciled);
  }

  setContentProvider(provider: () => ContentLookup): void
  {
    this.contentLocks.setProvider(provider);
  }

  setPluginProvider(provider: () => ReadonlyMap<string, InstalledPlugin>): void
  {
    this.pluginLocks.setProvider(provider);
  }

  undo(): void
  {
    this.step((current) => this.history.undo(current));
  }

  redo(): void
  {
    this.step((current) => this.history.redo(current));
  }

  applyScoreTransaction(commands: readonly ScoreCommand[], options: ScoreTransactionOptions = {}): ScoreTransactionOutcome
  {
    return this.scores.apply(commands, options);
  }

  status(): PersistenceStatus
  {
    return this.persistence.status(this.currentRevision);
  }

  canonicalPath(): string | null
  {
    return this.persistence.canonicalPath;
  }

  derivedChanged(stamp: { readonly projectId: string; readonly epoch: number }): void
  {
    if (this.project !== null && this.project.id === stamp.projectId && this.assets.epoch === stamp.epoch) {
      this.commit(this.project);
    }
  }

  get revision(): number
  {
    return this.currentRevision;
  }

  get persistedRevision(): number
  {
    return this.persistence.persistedRevision;
  }

  async saveProject(): Promise<void>
  {
    const path = this.persistence.canonicalPath;

    if (path === null) {
      throw new Error("use Save As for an unsaved project");
    }

    await this.saveTo(path);
  }

  async saveProjectAs(admittedPath?: string): Promise<boolean>
  {
    const project = this.get();
    const picked = admittedPath === undefined ? await this.port.pickSaveProjectFile({ suggestedName: project.name }) : { path: admittedPath };

    if (picked === null || this.project?.id !== project.id) {
      return false;
    }

    await this.saveTo(picked.path);
    this.autosave.resolveExternalConflict();

    return true;
  }

  async flush(): Promise<void>
  {
    await this.persistence.settle();
    await this.autosave.flush();

    if (this.project !== null) {
      await this.recovery.flushSnapshot(this.project.id);
    }
  }

  async closeProject(): Promise<void>
  {
    await this.flush();
    this.assets.clear();
    this.persistence.resetForNew();
    this.replace(null, 0);
  }

  projectRecovery(): ProjectRecoveryService
  {
    return this.recovery;
  }

  async restoreRecovery(projectId: ProjectFile["id"]): Promise<void>
  {
    const { project, meta, sounds, samples, pluginStates } = await this.recovery.open(projectId);

    this.assets.clear();
    this.assets.loadSounds(sounds ?? []);
    await this.assets.loadSamples(samples ?? []);
    await this.assets.pluginStates.load(pluginStates ?? []);
    this.persistence.resetForNew();
    this.replace(project, Math.max(1, meta.revision));
    this.scheduleRecovery();
  }

  dispose(): void
  {
    this.autosave.dispose();
    this.listeners.clear();
  }

  private replace(project: ProjectFile | null, revision: number): void
  {
    this.project = project;
    this.songId = project === null ? null : ProjectSongs.latest(project).id;
    this.currentRevision = revision;
    this.history.reset();
    this.autosave.resolveExternalConflict();
    this.autosave.notifyPathChanged();
    this.emit();
  }

  private commit(project: ProjectFile, songId: string = ProjectSongFocus.kept(this.get(), project, this.activeSong().id)): void
  {
    this.project = project;
    this.songId = songId;
    this.currentRevision += 1;
    this.scheduleRecovery();
    this.autosave.notifyRevision(this.currentRevision);
    this.emit();
  }

  private step(move: (current: ProjectFile) => ProjectFile | undefined): void
  {
    if (this.editLock.state().locked) {
      return;
    }

    const current = this.get();
    const target = move(current);

    if (target !== undefined) {
      this.commit(target, ProjectSongFocus.afterStep(current, target, this.activeSong().id));
    }
  }

  private scheduleRecovery(): void
  {
    const project = this.get();
    const assets = this.assets.recoveryRequest(() => ProjectReferenceAssets.referencedBy(project), ProjectPluginAssetsBuilder.of(project, false));

    this.recovery.scheduleSnapshot({ project, revision: this.currentRevision, persistedRevision: this.persistence.persistedRevision, canonicalPath: this.persistence.canonicalPath, assets });
  }

  private saveTo(path: string): Promise<void>
  {
    const project = this.get();
    const revision = this.currentRevision;
    const epoch = this.assets.epoch;

    return this.persistence.runExclusive(async () => {
      if (this.project?.id !== project.id || this.assets.epoch !== epoch) {
        return;
      }

      try {
        const assets = await this.assets.takeStems.resolve(project, this.assets.toRequest(ProjectReferenceAssets.referencedBy(project), ProjectPluginAssetsBuilder.of(project, true)));

        if (this.project?.id !== project.id || this.assets.epoch !== epoch) {
          return;
        }

        const saved = await this.port.saveProjectFile({
          path,
          project,
          revision,
          assets,
          expectedFingerprint: this.persistence.expectedFingerprintFor(path),
        });

        ProjectFilePersistence.assertEchoMatches(saved.revision, revision);

        if (this.project?.id !== project.id || this.assets.epoch !== epoch) {
          return;
        }

        this.persistence.recordPersisted(saved.path, saved.fingerprint, revision);
        this.persistence.resolveExternalConflict();
        await this.recovery.retire(project.id, revision).catch((error: unknown) => console.warn("[nodaw] recovery retirement failed", error));
      } catch (error) {
        if (this.project?.id !== project.id || this.assets.epoch !== epoch) {
          return;
        }

        this.persistence.recordFailure(ProjectFilePersistence.describe(error), ProjectFilePersistence.isExternalConflict(error));

        if (ProjectFilePersistence.isExternalConflict(error)) {
          this.autosave.notifyExternalConflict();
        }

        throw error;
      }
    }).finally(() => this.emit());
  }

  private emit(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
