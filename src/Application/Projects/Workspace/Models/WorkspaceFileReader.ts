import { DEFAULT_REFERENCE_IMAGE_LIMITS } from "@/Application/Chat/Config/ReferenceImageDefaults";
import { DocumentTextExtractor } from "@/Application/Chat/Documents/DocumentTextExtractor";
import { ReferenceImagePreparer } from "@/Application/Chat/Images/ReferenceImagePreparer";
import type { ReferenceImageDecoder } from "@/Application/Chat/Interfaces/ReferenceImageDecoder";
import type { WorkspaceFilePort } from "@/Application/Ports/Interfaces/WorkspaceFilePort";
import { WORKSPACE_FILE_LIMITS } from "@/Domain/Project/Config/WorkspaceFileConfig";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import type { TakeCardReader } from "../../Takes/Models/TakeCardReader";
import { WORKSPACE_FILE_READING } from "../Config/WorkspaceFileReadingConfig";
import type { PreparedWorkspaceFile } from "../Types/PreparedWorkspaceFile";
import type { WorkspaceFileReading } from "../Types/WorkspaceFileReading";

export class WorkspaceFileReader
{
  private readonly port: Pick<WorkspaceFilePort, "readWorkspaceFile">;
  private readonly images: ReferenceImagePreparer;
  private readonly prepared = new Map<string, Promise<PreparedWorkspaceFile>>();
  private readonly takes: TakeCardReader | null;

  constructor(port: Pick<WorkspaceFilePort, "readWorkspaceFile">, options: { readonly takes?: TakeCardReader; readonly decoder?: ReferenceImageDecoder } = {})
  {
    const { takes, decoder } = options;

    this.port = port;
    this.takes = takes ?? null;
    this.images = new ReferenceImagePreparer({ limits: { ...DEFAULT_REFERENCE_IMAGE_LIMITS, maxBytes: WORKSPACE_FILE_LIMITS.maxFileBytes.image }, ...(decoder === undefined ? {} : { decoder }) });
  }

  async read(file: WorkspaceFile, part = 1, signal?: AbortSignal): Promise<WorkspaceFileReading>
  {
    if (WorkspaceFiles.isAudio(file)) {
      if (this.takes === null) {
        throw new Error(`${file.name} is an audio take; takes cannot be read here.`);
      }

      return { kind: "take", ...(await this.takes.read(file, part, signal)) };
    }

    const prepared = await this.prepare(file);

    if (prepared.kind === "image") {
      return prepared;
    }

    const parts = prepared.parts.length;
    const index = Math.min(Math.max(1, Math.round(part)), parts);

    return { kind: "document", text: prepared.parts[index - 1] ?? "", part: index, parts };
  }

  async takeSummaries(files: readonly WorkspaceFile[]): Promise<ReadonlyMap<string, string>>
  {
    const takes = this.takes;

    if (takes === null) {
      return new Map();
    }

    const audio = files.filter((file) => WorkspaceFiles.isAudio(file));

    return new Map(await Promise.all(audio.map(async (file) => [file.id, await takes.summary(file)] as const)));
  }

  private prepare(file: WorkspaceFile): Promise<PreparedWorkspaceFile>
  {
    const held = this.prepared.get(file.sha256);

    if (held !== undefined) {
      this.prepared.delete(file.sha256);
      this.prepared.set(file.sha256, held);

      return held;
    }

    const work = this.decode(file);

    work.catch(() => this.prepared.delete(file.sha256));
    this.prepared.set(file.sha256, work);

    const oldest = this.prepared.keys().next();

    if (this.prepared.size > WORKSPACE_FILE_READING.cachedFiles && oldest.done !== true) {
      this.prepared.delete(oldest.value);
    }

    return work;
  }

  private async decode(file: WorkspaceFile): Promise<PreparedWorkspaceFile>
  {
    let bytes: Uint8Array;

    try {
      bytes = await this.port.readWorkspaceFile(file.sha256);
    } catch {
      throw new Error(`${file.name} is not on this computer; add the file again.`);
    }

    return WorkspaceFiles.isImage(file) ? this.image(file, bytes) : WorkspaceFileReader.document(file, bytes);
  }

  private async image(file: WorkspaceFile, bytes: Uint8Array): Promise<PreparedWorkspaceFile>
  {
    const result = await this.images.prepare({ name: file.name, mimeType: file.mediaType, bytes });
    const match = "attachment" in result ? /^data:([^;]+);base64,(.+)$/u.exec(result.attachment.modelDataUrl ?? "") : null;

    if (!("attachment" in result) || match?.[1] === undefined || match[2] === undefined) {
      throw new Error(`${file.name} could not be read as a picture.`);
    }

    return { kind: "image", mediaType: match[1], dataBase64: match[2], width: result.attachment.width, height: result.attachment.height };
  }

  private static async document(file: WorkspaceFile, bytes: Uint8Array): Promise<PreparedWorkspaceFile>
  {
    let text: string;

    try {
      text = await DocumentTextExtractor.extract(bytes, file.mediaType, { maxPages: WORKSPACE_FILE_READING.maxPages, maxChars: WORKSPACE_FILE_READING.maxChars });
    } catch {
      throw new Error(`${file.name} could not be read as text.`);
    }

    if (text.trim().length === 0) {
      throw new Error(`${file.name} has no text to read (a scanned PDF holds pictures only).`);
    }

    return { kind: "document", parts: WorkspaceFileReader.parts(text.slice(0, WORKSPACE_FILE_READING.maxChars)) };
  }

  private static parts(text: string): readonly string[]
  {
    const parts: string[] = [];
    let start = 0;

    while (start < text.length) {
      let end = Math.min(text.length, start + WORKSPACE_FILE_READING.partChars);
      const lineBreak = text.lastIndexOf("\n", end);

      if (end < text.length && lineBreak > start + WORKSPACE_FILE_READING.partChars / 2) {
        end = lineBreak + 1;
      }

      parts.push(text.slice(start, end));
      start = end;
    }

    return parts;
  }
}
