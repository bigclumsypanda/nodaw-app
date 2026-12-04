import type { TakeClipAssetSource } from "@/Application/Audio/Interfaces/TakeClipAssetSource";
import { TakeClipRequests } from "@/Application/Audio/Models/TakeClipRequests";
import { TakeClipScore } from "@/Application/Audio/Models/TakeClipScore";
import type { MusicAnalysisPort } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import { TAKE_CLIP } from "@/Domain/Music/Takes/Config/TakeClipConfig";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import type { ProjectTakeStemRequest } from "../../ProjectFiles/Types/ProjectAssetsRequest";
import type { TakeAnalyses } from "./TakeAnalyses";
import type { TakeCardReader } from "./TakeCardReader";

export class TakeClipAssets
{
  static async requests(project: ProjectFile, takes: TakeAnalyses, cards: Pick<TakeCardReader, "metadataOf">, port: Pick<MusicAnalysisPort, "takeSources">): Promise<ProjectTakeStemRequest[]>
  {
    const byFile = new Map<string, TakeClipAssetSource[]>();
    const held = new Map<string, ProjectTakeStemRequest>();

    for (const song of project.songs) {
      for (const source of TakeClipScore.sources(song.score)) {
        byFile.set(source.file, [...(byFile.get(source.file) ?? []), source]);
      }
    }

    for (const [id, clips] of byFile) {
      const file = project.files.find((candidate) => candidate.id === id && WorkspaceFiles.isAudio(candidate));

      const analysis = file === undefined ? null : await takes.analysis(file.sha256);

      if (file === undefined || analysis === null) {
        continue;
      }

      const sources = await port.takeSources(file.sha256);
      const metadata = await cards.metadataOf(file);
      const take = { sha256: file.sha256, name: file.name, analysis, metadata, stems: Object.fromEntries(sources.stems.map((stem) => [stem.name, stem.sha256])), clean: sources.clean };

      for (const { stem, clip } of clips) {
        const chosen = TakeClipRequests.plan(take, stem, clip);
        const plan = chosen?.ok === true && chosen.file === null ? TakeClipRequests.plan(take, stem, { ...clip, params: { ...clip.params, separation: "fast" } }) : chosen;

        if (plan?.ok === true && plan.file !== null && plan.file !== TAKE_CLIP.originalStem && plan.sourceSha256 !== null) {
          held.set(`${file.sha256}/${plan.file}`, { sha256: file.sha256, stem: stem.stem, file: plan.file, sourceSha256: plan.sourceSha256 });
        }
      }
    }

    return [...held.values()];
  }
}
