import type { OAuthLoopbackPort } from "@/Application/Ports/Interfaces/OAuthLoopbackPort";

export interface RecommendedPluginsSectionProps
{
  readonly browser: Pick<OAuthLoopbackPort, "openExternalUrl">;
}
