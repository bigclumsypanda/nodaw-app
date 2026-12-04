import type { SoundBankPort } from "@/Application/Ports/Interfaces/SoundBankPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";

export interface SoundBankImportInput
{
  readonly soundBanks: SoundBankPort | undefined;
  readonly projectFiles: ProjectFileService;
  readonly onNote: (message: string) => void;
  readonly onImported: () => void;
}
