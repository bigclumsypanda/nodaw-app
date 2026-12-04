export class DroppedFiles
{
  static carriesFiles(transfer: DataTransfer | null): boolean
  {
    return transfer !== null && [...transfer.types].includes("Files");
  }

  static isTextField(target: EventTarget | null): boolean
  {
    return target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea") !== null);
  }

  static of(transfer: DataTransfer | null): readonly File[]
  {
    if (transfer === null) {
      return [];
    }

    return [...transfer.files].filter((file) => file.size > 0 || file.type !== "");
  }
}
