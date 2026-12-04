import type { AutoMasterReport } from "@/Application/Audio/Interfaces/AutoMasterReport";

export function autoMasterReportFixture(overrides: Partial<AutoMasterReport> = {}): AutoMasterReport
{
  return {
    tone: "auto",
    state: "measuring",
    profile: "neutral",
    reference: null,
    bands: [],
    targetBandsDb: Array.from({ length: 30 }, () => -20),
    toleranceDb: Array.from({ length: 30 }, () => 2),
    measuredBandsDb: null,
    masteredBandsDb: null,
    loudness: { gainDb: 0.5, source: "preset", measuredLufs: null, targetLufs: -14 },
    glue: "clean",
    width: 1,
    monoBelowHz: 120,
    clip: true,
    ...overrides,
  };
}
