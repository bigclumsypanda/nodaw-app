export interface ChatAttachmentFilesController
{
  readonly pick: (() => Promise<readonly File[] | null>) | undefined;
  readonly registerDrop: (add: ((files: readonly File[]) => Promise<void>) | null) => void;
  readonly addFiles: (files: readonly File[]) => Promise<void>;
}
