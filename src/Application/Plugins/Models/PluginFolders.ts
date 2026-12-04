import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";

export class PluginFolders
{
  private readonly host: Pick<PluginHostPort, "pickPluginFolder" | "pluginFolders" | "removePluginFolder">;
  private list: readonly string[] = [];

  constructor(host: Pick<PluginHostPort, "pickPluginFolder" | "pluginFolders" | "removePluginFolder">)
  {
    this.host = host;
  }

  get folders(): readonly string[]
  {
    return this.list;
  }

  async load(): Promise<void>
  {
    this.list = await this.host.pluginFolders().catch(() => []);
  }

  async add(grant: () => Promise<string | null> = () => this.host.pickPluginFolder()): Promise<boolean>
  {
    if ((await grant()) === null) {
      return false;
    }

    await this.load();

    return true;
  }

  async remove(folder: string): Promise<void>
  {
    await this.host.removePluginFolder(folder);
    await this.load();
  }
}
