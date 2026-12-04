import os from "node:os";
import path from "node:path";
import process from "node:process";

export function desktopContentRoot()
{
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "app.nodaw.desktop", "content");
  }

  if (process.platform === "win32") {
    return path.join(process.env["APPDATA"] ?? path.join(os.homedir(), "AppData", "Roaming"), "app.nodaw.desktop", "content");
  }

  return path.join(process.env["XDG_DATA_HOME"] ?? path.join(os.homedir(), ".local", "share"), "app.nodaw.desktop", "content");
}
