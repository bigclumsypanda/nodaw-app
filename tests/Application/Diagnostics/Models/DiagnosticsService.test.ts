import { describe, expect, it } from "vitest";

import { DiagnosticsService } from "@/Application/Diagnostics/Models/DiagnosticsService";
import { StructuredLoggerFactory } from "@/Application/Diagnostics/Models/StructuredLoggerFactory";
import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import type { ProviderProfileRecord } from "@/Application/Persistence/Interfaces/ProviderProfileRecord";
import type { ProviderRepository } from "@/Application/Persistence/Interfaces/ProviderRepository";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { PiRuntimeFactory } from "@/Infrastructure/Ai/Pi/Models/PiRuntimeFactory";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";

describe("diagnostics service", () => {
  it("collects versions and non-secret settings without document content", async () => {
    const bridge = new MockNativeBridge();
    const persistence = DatabaseServiceFactory.create(bridge);
    await persistence.init();
    const preferences = PreferencesServiceFactory.create(persistence.preferences);
    await preferences.setLocale("en");
    const logger = StructuredLoggerFactory.create();

    logger.log("error", "import.failed", {
      prompt: "private prompt",
      references: ["private-reference"],
      apiKey: "secret-token",
    });

    const bundle = await DiagnosticsService.collect({ bridge, preferences, logger });
    const serialized = JSON.stringify(bundle);

    expect(bundle.schema).toBe("nodaw/diagnostics");
    expect(bundle.app).toMatchObject({ name: "NoDAW", platform: "linux" });
    expect(bundle.settings.preferences).toMatchObject({ locale: "en" });
    expect(bundle.health.checks).toEqual([{ id: "app-data-dir", ok: true }]);
    expect(bundle.errors).toHaveLength(1);
    expect(serialized).not.toContain("private prompt");
    expect(serialized).not.toContain("private-reference");
    expect(serialized).not.toContain("secret-token");
  });

  it("reports plugins by name, version and health, never with paths on this computer", async () => {
    const bridge = new MockNativeBridge();
    const persistence = DatabaseServiceFactory.create(bridge);
    await persistence.init();
    const preferences = PreferencesServiceFactory.create(persistence.preferences);

    await preferences.setPlugins({ folders: ["/home/someone/plugins"], disabled: [], noticeAccepted: true } as Parameters<typeof preferences.setPlugins>[0]);

    const row = {
      id: "org.example.synth",
      name: "Synth",
      vendor: "Example",
      version: "1.2",
      format: "clap" as const,
      kind: "instrument" as const,
      path: "/home/someone/plugins/Synth.clap",
      presets: 3,
      measured: 1,
      measureFailed: 0,
      measuredSilent: 0,
      measuringNow: false,
      measuring: false,
      bridged: false,
      settle: "auto" as const,
      quality: { rating: null, kinds: [], kindsFrom: null, disabledKinds: [], product: null, container: false },
    };

    const snapshot = {
      rows: [{ ...row, status: "blocked" as const, reason: "the plugin crashed while scanning /home/someone/plugins/Synth.clap" }],
      locations: [],
      folders: [],
      noticeAccepted: true,
      scan: null,
      error: null,
      ready: true,
    };

    const instances = [{
      instance: 1,
      pluginId: row.id,
      node: "track:lead",
      misses: 2,
      crashed: true,
      cpuPercent: 3.4,
      loading: false,
      warning: "plugin org.example.synth crashed; log at C:\\Users\\someone\\synth.log",
    }];

    const bundle = await DiagnosticsService.collect({ bridge, preferences, plugins: { snapshot: () => snapshot, instances: () => instances } });
    const serialized = JSON.stringify(bundle);

    expect(bundle.plugins).toEqual([
      {
        id: row.id,
        name: "Synth",
        vendor: "Example",
        version: "1.2",
        kind: "instrument",
        file: "Synth.clap",
        status: "blocked",
        reason: "the plugin crashed while scanning …/Synth.clap",
        instances: [{ cpuPercent: 3, misses: 2, crashed: true, warning: "plugin org.example.synth crashed; log at …/synth.log" }],
      },
    ]);

    expect(serialized).not.toContain("someone");
  });

  it("redacts provider credential values from the diagnostics bundle", async () => {
    const bridge = new MockNativeBridge();
    await bridge.setProviderCredential("profile-1", "sk-super-secret-value");
    const persistence = DatabaseServiceFactory.create(bridge);
    await persistence.init();
    const preferences = PreferencesServiceFactory.create(persistence.preferences);

    const profile: ProviderProfileRecord = {
      id: "profile-1",
      name: "Hosted compatible",
      providerType: "openai-compatible",
      baseUrl: "https://api.example.com/v1",
      isDefault: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const repository = {
      getProfile: () => Promise.resolve(profile),
      listProfiles: () => Promise.resolve([profile]),
      listModels: () => Promise.resolve([]),
    } as unknown as ProviderRepository;

    const runtime = PiRuntimeFactory.create({ repository, credentialPort: bridge });

    const bundle = await DiagnosticsService.collect({ bridge, preferences, providerRegistry: runtime.providerRegistry });
    const serialized = JSON.stringify(bundle);

    expect(bundle.settings.providers?.[0]).toMatchObject({ name: "Hosted compatible", credentialConfigured: true });
    expect(serialized).not.toContain("sk-super-secret-value");
  });

  it("passes the sanitized JSON to the user-selected native destination", async () => {
    const bridge = new MockNativeBridge({ nextDiagnosticsPick: { path: "/tmp/diagnostics.json" } });
    const persistence = DatabaseServiceFactory.create(bridge);
    await persistence.init();
    const preferences = PreferencesServiceFactory.create(persistence.preferences);

    await expect(DiagnosticsService.exportBundle({
      bridge,
      preferences,
      now: () => new Date("2026-09-07T01:02:03.000Z"),
    })).resolves.toBe("/tmp/diagnostics.json");

    expect(bridge.exportedDiagnostics).toContain('"schema": "nodaw/diagnostics"');
    expect(bridge.calls).toContain("exportDiagnostics");
  });
});
