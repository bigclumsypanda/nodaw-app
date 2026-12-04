import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectReferenceAssets } from "@/Application/Projects/ProjectFiles/Models/ProjectReferenceAssets";
import { ProjectStampGuard } from "@/Application/Projects/ProjectFiles/Models/ProjectStampGuard";
import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import type { GearDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import type { GearItem } from "../Interfaces/GearItem";
import { GearNames } from "./GearNames";

export class GearAssigner
{
  private readonly projectFiles: ProjectFileService;
  private readonly read: (item: GearItem) => Promise<string>;

  constructor(projectFiles: ProjectFileService, read: (item: GearItem) => Promise<string>)
  {
    this.projectFiles = projectFiles;
    this.read = read;
  }

  async prepare(item: GearItem, track: string, declared: readonly GearDef[] = this.declared()): Promise<ScoreCommand[]>
  {
    const stamp = ProjectStampGuard.stamp(this.projectFiles);
    const bytes = Base64Bytes.decode(await this.read(item));
    const asset = await GearNames.asset(item, bytes);

    ProjectStampGuard.assertCurrent(this.projectFiles, stamp, "reading the file");

    if (!this.projectFiles.assets.registeredSamples().has(asset) && !await this.projectFiles.assets.addGearSample(asset, bytes, stamp.epoch)) {
      const reason = this.projectFiles.assets.refusedSamples().get(asset);

      throw new Error(reason === undefined ? `\`${item.name}\` could not be added to the project.` : `\`${item.name}\` was refused: ${reason}`);
    }

    ProjectStampGuard.assertCurrent(this.projectFiles, stamp, "adding the file");
    const inUse = new Set([...ProjectReferenceAssets.referencedBy(this.projectFiles.get()), ...declared.map((entry) => entry.asset)]);

    this.projectFiles.assets.trimGear(inUse, asset);

    return GearAssigner.commands(declared, item.kind, asset, item.name, track);
  }

  async assign(item: GearItem, track: string): Promise<void>
  {
    const outcome = this.projectFiles.applyScoreTransaction(await this.prepare(item, track));

    if (!outcome.ok) {
      throw new Error(outcome.error);
    }
  }

  static commands(declared: readonly GearDef[], kind: GearDef["kind"], asset: string, name: string, track: string): ScoreCommand[]
  {
    const existing = declared.find((entry) => entry.kind === kind && entry.asset === asset);
    const alias = existing?.alias ?? GearNames.alias(name, new Set(declared.filter((entry) => entry.kind === kind).map((entry) => entry.alias)));
    const declare: ScoreCommand[] = existing === undefined ? [{ kind: "setGear", gear: kind, alias, asset }] : [];

    return [...declare, { kind: "setTrack", track, [kind]: alias }];
  }

  private declared(): readonly GearDef[]
  {
    return ScoreParseMemo.parse(this.projectFiles.activeSong().score).gear;
  }
}
