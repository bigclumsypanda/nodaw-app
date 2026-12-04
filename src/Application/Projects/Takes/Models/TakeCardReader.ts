import type { WorkspaceFilePort } from "@/Application/Ports/Interfaces/WorkspaceFilePort";
import type { TakeMetadata } from "@/Domain/Music/Takes/Interfaces/TakeMetadata";
import type { TakeSketch } from "@/Domain/Music/Takes/Interfaces/TakeSketch";
import { TakeSketchBuilder } from "@/Domain/Music/Takes/Models/TakeSketchBuilder";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import type { ProjectFileService } from "../../ProjectFiles/Models/ProjectFileService";
import { TAKE_KEPT_SKETCHES } from "../Config/TakeCardConfig";
import type { TakeAnalyses } from "./TakeAnalyses";
import { TakeMetadataParser } from "./TakeMetadataParser";

export class TakeCardReader
{
  private readonly takes: TakeAnalyses;
  private readonly files: Pick<ProjectFileService, "current">;
  private readonly port: Pick<WorkspaceFilePort, "readWorkspaceFile">;
  private readonly sketches = new Map<string, TakeSketch>();

  constructor(takes: TakeAnalyses, files: Pick<ProjectFileService, "current">, port: Pick<WorkspaceFilePort, "readWorkspaceFile">)
  {
    this.takes = takes;
    this.files = files;
    this.port = port;
  }

  async sketch(file: WorkspaceFile, signal?: AbortSignal): Promise<TakeSketch>
  {
    const settled = await this.takes.settled(file.sha256, signal);

    if (settled.status.state === "unavailable") {
      throw new Error(`${file.name} cannot be analyzed yet: install the Music analysis pack on the Content page (${settled.status.message}).`);
    }

    if (settled.status.state === "failed") {
      throw new Error(`The analysis of ${file.name} failed: ${settled.status.message}`);
    }

    const metadataFile = TakeCardReader.metadataFile(this.files.current()?.files ?? [], file);
    const key = `${file.sha256}:${this.takes.revision(file.sha256)}:${file.name}:${metadataFile?.sha256 ?? ""}`;
    const kept = this.sketches.get(key);

    if (kept !== undefined) {
      return kept;
    }

    const analysis = await this.takes.analysis(file.sha256);

    if (analysis === null) {
      throw new Error(`The analysis of ${file.name} is not on this computer; it is made again when the file is added again.`);
    }

    const sketch = TakeSketchBuilder.build({ name: file.name, analysis, metadata: await this.metadataOf(file) });

    this.sketches.set(key, sketch);

    for (const old of this.sketches.keys()) {
      if (this.sketches.size <= TAKE_KEPT_SKETCHES) {
        break;
      }

      this.sketches.delete(old);
    }

    return sketch;
  }

  async read(file: WorkspaceFile, part: number, signal?: AbortSignal): Promise<{ readonly text: string; readonly part: number; readonly parts: number }>
  {
    const sketch = await this.sketch(file, signal);
    const parts = sketch.parts;
    const index = Math.min(Math.max(1, Math.round(part)), parts.length);

    return { text: parts[index - 1] ?? "", part: index, parts: parts.length };
  }

  async summary(file: WorkspaceFile): Promise<string>
  {
    const status = this.takes.state(file.sha256).status;

    switch (status.state) {
      case "ready":
        try {
          return (await this.sketch(file)).summary;
        } catch {
          return "analysis not readable";
        }

      case "running":
        return `analysing ${Math.round(status.fraction * 100)} %`;

      case "failed":
        return "analysis failed";

      case "unavailable":
        return "needs the Music analysis pack (Content page)";

      default:
        return "waiting for analysis";
    }
  }

  metadataOf(file: WorkspaceFile): Promise<TakeMetadata | null>
  {
    return this.metadata(TakeCardReader.metadataFile(this.files.current()?.files ?? [], file));
  }

  private static metadataFile(files: readonly WorkspaceFile[], file: WorkspaceFile): WorkspaceFile | undefined
  {
    const stem = WorkspaceFiles.stem(file.name).toLowerCase();

    return files.find((other) => other.mediaType === "application/json" && WorkspaceFiles.stem(other.name).toLowerCase() === stem);
  }

  private async metadata(file: WorkspaceFile | undefined): Promise<TakeMetadata | null>
  {
    if (file === undefined) {
      return null;
    }

    try {
      return TakeMetadataParser.parse(new TextDecoder().decode(await this.port.readWorkspaceFile(file.sha256)));
    } catch {
      return null;
    }
  }
}
