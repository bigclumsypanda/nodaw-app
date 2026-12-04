import { useTranslation } from "react-i18next";

import type { McpServerRuntimeState } from "@/Application/Mcp/Interfaces/McpServerRuntimeState";

export function McpLiveStatus({ state }: { readonly state: McpServerRuntimeState })
{
  const { t } = useTranslation();

  return (
    <p className="text-xs text-muted-foreground" data-testid={`mcp-live-${state.serverId}`}>
      {t("project:mcp.liveSummary", {
        status: t(`project:mcp.status.${state.status}`),
        registered: state.registeredToolCount,
      })}
      {state.serverName !== null && ` · ${state.serverName} ${state.serverVersion ?? ""}`.trimEnd()}
      {state.message !== null && <span className="text-destructive">· {state.message}</span>}
    </p>
  );
}
