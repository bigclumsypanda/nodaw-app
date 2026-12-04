import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { MCP_SERVER_ONLY_TOOL_NAMES } from "@/Application/Agents/Config/AgentToolNames";
import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import { ToolActivityCard } from "@/Views/Containers/Chat/ToolActivityCard";
import { i18n, I18nInitializer } from "@/Views/Translations";

const ALL_TOOL_NAMES = [...MCP_SERVER_ONLY_TOOL_NAMES];

function activity(status: ChatToolActivity["status"]): ChatToolActivity
{
  return {
    toolCallId: "call-1",
    toolName: "get_project_context",
    kind: "read",
    status,
    summary: null,
    detail: null,
    revision: null,
    operationId: null,
    durationMs: null,
    affectedIds: [],
  };
}

describe("ToolActivityCard", () => {
  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it.each([
    { status: "requested" as const, label: "Reading project context" },
    { status: "running" as const, label: "Reading project context" },
    { status: "failed" as const, label: "Reading project context" },
    { status: "succeeded" as const, label: "Read project context" },
  ])("names a $status call '$label'", ({ status, label }) => {
    render(<ToolActivityCard activity={activity(status)} />);

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("displays an unknown remote tool name without requesting a missing translation", () => {
    render(<ToolActivityCard activity={{ ...activity("running"), toolName: "remote_analysis" }} />);
    expect(screen.getByText("remote_analysis")).toBeInTheDocument();
  });

  it("has an in-progress and a finished label for every agent tool", () => {
    const missing = ALL_TOOL_NAMES.flatMap((name) => ["tools", "toolsInProgress"].map((set) => `chat.${set}.${name}`)).filter((key) => !i18n.exists(key, { ns: "editor" }));

    expect(missing).toEqual([]);
  });
});
