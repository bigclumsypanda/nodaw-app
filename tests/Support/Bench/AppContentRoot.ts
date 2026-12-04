import os from "node:os";
import path from "node:path";

import { APP_IDENTIFIER } from "./Config/ReferenceSongBenchConfig";

export class AppContentRoot
{
  static resolve(): string
  {
    const override = process.env["NODAW_CONTENT_DIR"] ?? "";

    if (override !== "") {
      return override;
    }

    return path.join(AppContentRoot.dataDirectory(), APP_IDENTIFIER, "content");
  }

  private static dataDirectory(): string
  {
    switch (process.platform) {
      case "darwin":
        return path.join(os.homedir(), "Library", "Application Support");

      case "win32":
        return process.env["APPDATA"] ?? path.join(os.homedir(), "AppData", "Roaming");

      default:
        return process.env["XDG_DATA_HOME"] || path.join(os.homedir(), ".local", "share");
    }
  }
}
