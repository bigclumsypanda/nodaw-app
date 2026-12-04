import type { PluginSettleSetting } from "@/Application/Ports/Interfaces/PluginSettleSetting";

export class PluginSettleSettings
{
  static valid(settle: Readonly<Record<string, unknown>> | undefined): Record<string, PluginSettleSetting>
  {
    return Object.fromEntries(
      Object.entries(settle ?? {}).filter((entry): entry is [string, PluginSettleSetting] =>
        entry[1] === "off" || (Number.isInteger(entry[1]) && (entry[1] as number) >= 1 && (entry[1] as number) <= 600)
      ),
    );
  }
}
