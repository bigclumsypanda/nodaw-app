import type { AttachmentAdapter, CompleteAttachment, PendingAttachment, ThreadUserMessagePart } from "@assistant-ui/react";

import { ChatDocumentPreparer } from "@/Application/Chat/Documents/ChatDocumentPreparer";
import { ReferenceImagePreparer } from "@/Application/Chat/Images/ReferenceImagePreparer";
import type { ChatAttachmentRef } from "@/Application/Chat/Interfaces/ChatAttachmentRef";
import type { WorkspaceFileSink } from "@/Application/Projects/Workspace/Interfaces/WorkspaceFileSink";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import { CHAT_SVG_MEDIA_TYPE } from "../Config/ChatAttachmentSourceConfig";
import { ACCEPT, SVG_FILE_EXTENSION } from "../Config/ProjectChatAttachmentConfig";

export class ProjectChatAttachmentAdapter implements AttachmentAdapter
{
  readonly accept = ACCEPT;
  private readonly preparer = new ReferenceImagePreparer();
  private readonly files: WorkspaceFileSink | undefined;

  constructor(files?: WorkspaceFileSink)
  {
    this.files = files;
  }

  async add(state: { file: File }): Promise<PendingAttachment>
  {
    if (state.file.type === CHAT_SVG_MEDIA_TYPE || state.file.name.toLowerCase().endsWith(SVG_FILE_EXTENSION)) {
      return ProjectChatAttachmentAdapter.failed(state.file, state.file.name, "unsupported-type");
    }

    const audio = WorkspaceFiles.typeOfName(state.file.name);

    if (audio?.kind === "audio") {
      return this.audio(state.file, audio.mediaType);
    }

    if (!state.file.type.startsWith("image/") && !/\.(png|jpe?g|webp|gif)$/i.test(state.file.name)) {
      try {
        const prepared = await ChatDocumentPreparer.prepare(state.file);
        const document = { ...prepared, name: await this.fileName(state.file, prepared.name) };

        return {
          id: document.id,
          type: "document",
          name: document.name,
          file: state.file,
          status: { type: "requires-action", reason: "composer-send" },
          content: [{ type: "file", data: "", mimeType: document.mediaType, filename: document.name, providerMetadata: { nodaw: { attachment: ProjectChatAttachmentAdapter.metadata(document) } } }],
        };
      } catch (error) {
        const code = error instanceof Error ? error.message : "decode-failed";

        return ProjectChatAttachmentAdapter.failed(state.file, state.file.name, code, "document");
      }
    }

    let bytes: Uint8Array;

    try {
      bytes = new Uint8Array(await state.file.arrayBuffer());
    } catch {
      return ProjectChatAttachmentAdapter.failed(state.file, state.file.name, "decode-failed");
    }

    const result = await this.preparer.prepare({ name: state.file.name, mimeType: state.file.type, bytes });

    if ("rejection" in result) {
      return ProjectChatAttachmentAdapter.failed(state.file, result.rejection.name, result.rejection.code);
    }

    if (result.attachment.status === "invalid") {
      return ProjectChatAttachmentAdapter.failed(state.file, result.attachment.name, result.attachment.errorCode ?? "thumbnail-unavailable");
    }

    const image = { ...result.attachment, name: await this.fileName(state.file, result.attachment.name, bytes) };

    return {
      id: image.id,
      type: "image",
      name: image.name,
      file: state.file,
      status: { type: "requires-action", reason: "composer-send" },
      content: [ProjectChatAttachmentAdapter.part(image)],
    };
  }

  private async audio(file: File, mediaType: string): Promise<PendingAttachment>
  {
    if (this.files === undefined) {
      return ProjectChatAttachmentAdapter.failed(file, file.name, "unsupported-type", "file");
    }

    const id = crypto.randomUUID();
    const name = await this.fileName(file, file.name);

    const take: ChatAttachmentRef = {
      id,
      name,
      mediaType,
      sizeBytes: file.size,
      width: null,
      height: null,
      thumbnailDataUrl: null,
      modelDataUrl: null,
      documentText: null,
      status: "ready",
      errorCode: null,
    };

    return {
      id,
      type: "file",
      name,
      file,
      status: { type: "requires-action", reason: "composer-send" },
      content: [{ type: "file", data: "", mimeType: mediaType, filename: name, providerMetadata: { nodaw: { attachment: ProjectChatAttachmentAdapter.metadata(take) } } }],
    };
  }

  send(attachment: PendingAttachment): Promise<CompleteAttachment>
  {
    return Promise.resolve({ ...attachment, status: { type: "complete" }, content: [...(attachment.content ?? [])] });
  }

  remove(): Promise<void>
  {
    return Promise.resolve();
  }

  private async fileName(file: File, fallback: string, read?: Uint8Array): Promise<string>
  {
    if (this.files === undefined) {
      return fallback;
    }

    try {
      const bytes = read ?? new Uint8Array(await file.arrayBuffer());
      const added = await this.files.add({ name: file.name, bytes });

      return added?.name ?? fallback;
    } catch {
      return fallback;
    }
  }

  private static part(attachment: ChatAttachmentRef): ThreadUserMessagePart
  {
    const image = attachment.thumbnailDataUrl ?? attachment.modelDataUrl ?? "";

    return { type: "image", image, filename: attachment.name, providerMetadata: { nodaw: { attachment: ProjectChatAttachmentAdapter.metadata(attachment) } } };
  }

  private static metadata(attachment: ChatAttachmentRef): Record<string, string | number | null>
  {
    return {
      id: attachment.id,
      name: attachment.name,
      mediaType: attachment.mediaType,
      sizeBytes: attachment.sizeBytes,
      width: attachment.width,
      height: attachment.height,
      thumbnailDataUrl: attachment.thumbnailDataUrl,
      modelDataUrl: attachment.modelDataUrl,
      documentText: attachment.documentText ?? null,
      status: attachment.status,
      errorCode: attachment.errorCode,
    };
  }

  private static failed(file: File, name: string, code: string, type: "image" | "document" | "file" = "image"): PendingAttachment
  {
    return {
      id: crypto.randomUUID(),
      type,
      name,
      file,
      status: { type: "incomplete", reason: "error", message: code },
    };
  }
}
