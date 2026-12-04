import { Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import { useMcpServerSnapshot } from "@/Views/Hooks/Chat/useMcpServerSnapshot";
import { MCP_SERVER_TOOL_GROUPS } from "@/Views/Models/Chat/McpServer/Config/McpServerToolGroups";
import { MCP_SERVER_TOOL_CATALOGUE } from "@/Views/Models/Chat/McpServer/Config/McpServerToolPresets";
import type { McpServerController } from "@/Views/Models/Chat/McpServer/McpServerController";

import { McpServerToolGroupCard } from "./McpServerToolGroupCard";

export function McpServerToolsSection({ controller }: { readonly controller: McpServerController })
{
  const { t } = useTranslation("editor");
  const disabled = new Set(useMcpServerSnapshot(controller).settings.disabledTools ?? []);
  const enabledCount = MCP_SERVER_TOOL_CATALOGUE.filter((tool) => !disabled.has(tool)).length;

  return (
    <PageSection
      icon={Wrench}
      actions={<span className="text-[11px] text-muted-foreground tabular-nums">{t("chat.mcp.toolsCount", { enabled: enabledCount, total: MCP_SERVER_TOOL_CATALOGUE.length })}</span>}
      description={t("chat.mcp.toolsHint")}
      testId="mcp-server-tools"
      title={t("chat.mcp.tools")}
    >
      <div className="flex flex-col gap-2">
        {MCP_SERVER_TOOL_GROUPS.map((group) => <McpServerToolGroupCard key={group.id} controller={controller} disabled={disabled} group={group} />)}
      </div>
    </PageSection>
  );
}
