// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { McpServerSettingsPanel } from "@/Views/Containers/Chat/McpServerSettingsPanel";

import { fakeMcpServerController } from "@test/Fakes/FakeMcpServerController";

const opened: string[] = [];

const browser = {
  openExternalUrl: (url: string): Promise<void> => {
    opened.push(url);

    return Promise.resolve();
  },
};

describe("McpServerSettingsPanel", () => {
  it("starts the server and shows its address and client commands", async () => {
    const controller = fakeMcpServerController();
    await controller.initialize();
    render(<McpServerSettingsPanel browser={browser} controller={controller} />);

    act(() => {
      fireEvent.click(screen.getByTestId("mcp-server-start"));
    });

    expect(await screen.findByText("http://127.0.0.1:7440/mcp")).toBeInTheDocument();
    expect(screen.getByTestId("mcp-client-setup")).toHaveTextContent("mcp-remote");

    fireEvent.click(screen.getByTestId("mcp-client-claude-code"));
    expect(screen.getByText("claude mcp add --transport http nodaw http://127.0.0.1:7440/mcp")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("mcp-client-cursor"));
    fireEvent.click(screen.getByRole("button", { name: "Add to Cursor" }));
    expect(opened.at(-1)).toMatch(/^cursor:\/\/anysphere\.cursor-deeplink\/mcp\/install\?name=nodaw&config=/u);
  });

  it("switches access and rejects a privileged port", async () => {
    const controller = fakeMcpServerController();
    await controller.initialize();
    render(<McpServerSettingsPanel browser={browser} controller={controller} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "Local network" }));
      await Promise.resolve();
    });

    expect(controller.snapshot().settings.exposure).toBe("network");

    const port = screen.getByLabelText("Port");
    fireEvent.change(port, { target: { value: "80" } });
    fireEvent.blur(port);

    expect(screen.getByRole("alert")).toHaveTextContent("Enter a port between 1024 and 65535.");
    expect(controller.snapshot().settings.port).toBe(7440);
  });

  it("allows disabling the project-context tool", async () => {
    const controller = fakeMcpServerController();
    await controller.initialize();
    render(<McpServerSettingsPanel browser={browser} controller={controller} />);

    fireEvent.click(screen.getByRole("button", { name: "Show Project context tools" }));

    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: "Offer get_project_context to MCP clients" }));
      await Promise.resolve();
    });

    expect(controller.disabledTools()).toEqual(new Set(["get_project_context"]));
    expect(screen.getByRole("switch", { name: "Offer get_project_context to MCP clients" })).not.toBeChecked();
  });
});
