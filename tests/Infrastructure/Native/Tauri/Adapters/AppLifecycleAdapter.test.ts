import { describe, expect, it, vi } from "vitest";

import type { AppHealth } from "@/Application/Ports/Interfaces/AppHealth";
import type { AppMetadata } from "@/Application/Ports/Interfaces/AppMetadata";

const { invokeMock, listenMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  listenMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/event", () => ({ listen: listenMock }));

import { AppLifecycleAdapter } from "@/Infrastructure/Native/Tauri/Adapters/AppLifecycleAdapter";

const METADATA: AppMetadata = {
  name: "NoDAW",
  version: "0.1.0",
  tauriVersion: "2.11.5",
  platform: "linux",
  arch: "x86_64",
};

const HEALTH: AppHealth = { ok: true, checks: [] };

describe("app lifecycle adapter command contract", () => {
  it("subscribes before replaying cold-start and forwards live external opens", async () => {
    const unlisten = vi.fn();
    listenMock.mockResolvedValueOnce(unlisten);
    invokeMock.mockResolvedValueOnce([{ args: ["NoDAW", "/tmp/cold-start.nodaw"], cwd: "/tmp" }]);
    const received: unknown[] = [];
    const adapter = AppLifecycleAdapter.create();

    await adapter.listenForExternalOpens((event) => received.push(event));

    const eventListener = listenMock.mock.calls[0]?.[1] as ((event: { readonly payload: unknown }) => void) | undefined;
    eventListener?.({ payload: { args: ["/tmp/live.nodaw"], cwd: "/tmp" } });

    expect(listenMock).toHaveBeenCalledWith("nodaw://external-open", expect.any(Function));
    expect(invokeMock).toHaveBeenCalledWith("app.external_open_ready");

    expect(received).toEqual([
      { args: ["NoDAW", "/tmp/cold-start.nodaw"], cwd: "/tmp" },
      { args: ["/tmp/live.nodaw"], cwd: "/tmp" },
    ]);

    invokeMock.mockClear();
    listenMock.mockClear();
  });

  it("buffers live external opens until the startup replay completes", async () => {
    const unlisten = vi.fn();
    listenMock.mockResolvedValueOnce(unlisten);
    let resolveReady!: (events: unknown[]) => void;
    invokeMock.mockImplementationOnce(() => new Promise<unknown[]>((resolve) => (resolveReady = resolve)));
    const received: unknown[] = [];
    const adapter = AppLifecycleAdapter.create();

    const subscribed = adapter.listenForExternalOpens((event) => received.push(event));
    const eventListener = listenMock.mock.calls[0]?.[1] as ((event: { readonly payload: unknown }) => void) | undefined;
    eventListener?.({ payload: { args: ["/tmp/live.nodaw"], cwd: "/tmp" } });
    await Promise.resolve();
    expect(received).toEqual([]);

    resolveReady([{ args: ["NoDAW", "/tmp/cold-start.nodaw"], cwd: "/tmp" }]);
    await subscribed;

    expect(received).toEqual([
      { args: ["NoDAW", "/tmp/cold-start.nodaw"], cwd: "/tmp" },
      { args: ["/tmp/live.nodaw"], cwd: "/tmp" },
    ]);

    invokeMock.mockClear();
    listenMock.mockClear();
  });

  it("uses the names explicitly registered by the Rust command handlers", async () => {
    invokeMock.mockResolvedValueOnce(METADATA).mockResolvedValueOnce(HEALTH);

    const adapter = AppLifecycleAdapter.create();

    await expect(adapter.getAppMetadata()).resolves.toEqual(METADATA);
    await expect(adapter.getAppHealth()).resolves.toEqual(HEALTH);

    expect(invokeMock).toHaveBeenNthCalledWith(1, "app.metadata");
    expect(invokeMock).toHaveBeenNthCalledWith(2, "app.health");
  });

  it("exports diagnostics through the user-selected native destination", async () => {
    invokeMock.mockResolvedValueOnce({ path: "/tmp/nodaw-diagnostics.json" });

    const adapter = AppLifecycleAdapter.create();
    await expect(adapter.exportDiagnostics('{"schema":"nodaw/diagnostics"}', "report.json")).resolves.toEqual({ path: "/tmp/nodaw-diagnostics.json" });

    expect(invokeMock).toHaveBeenCalledWith("diagnostics.export_bundle", {
      request: {
        content: '{"schema":"nodaw/diagnostics"}',
        suggestedName: "report.json",
      },
    });
  });

  it("maps a string ACL denial to permission.denied", async () => {
    invokeMock.mockRejectedValueOnce("Command app.health not allowed by ACL");

    const adapter = AppLifecycleAdapter.create();

    await expect(adapter.getAppHealth()).rejects.toMatchObject({
      code: "permission.denied",
    });
  });
});
