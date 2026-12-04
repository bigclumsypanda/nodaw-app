import type { AppUpdateCheck } from "../Types/AppUpdateCheck";
import type { AppUpdateDownloadProgress } from "./AppUpdateDownloadProgress";

export interface AppUpdatePort
{
  checkForAppUpdate(): Promise<AppUpdateCheck>;
  downloadAppUpdate(onProgress: (progress: AppUpdateDownloadProgress) => void): Promise<void>;
  // Restarts into the new version, so a successful call never resolves; on failure it rejects and the package stays ready.
  installAppUpdate(): Promise<void>;
}
