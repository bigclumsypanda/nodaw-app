import type { ListenCardEventWindow, ListenCardFinding, ListenCardFindingClass, ListenCardRange, ListenCardResult } from "./Types/ListenCardTypes";

export class ListenCardModel
{
  static readonly classes: readonly ListenCardFindingClass[] = ["fault", "contract", "observation"];

  static from(output: string | null | undefined): ListenCardResult | null
  {
    const record = ListenCardModel.parse(output);

    if (record === null) {
      return null;
    }

    return {
      range: ListenCardModel.range(record["range"]),
      findings: ListenCardModel.findings(record["findings"]),
      eventWindow: ListenCardModel.eventWindow(record["eventWindow"]),
      warnings: ListenCardModel.strings(record["warnings"]),
    };
  }

  static group(findings: readonly ListenCardFinding[], className: ListenCardFindingClass): readonly ListenCardFinding[]
  {
    return findings.filter((finding) => finding.className === className);
  }

  private static range(value: unknown): ListenCardRange | null
  {
    const record = ListenCardModel.record(value);

    if (record === null) {
      return null;
    }

    const fromFrame = ListenCardModel.number(record["fromFrame"]);
    const toFrame = ListenCardModel.number(record["toFrame"]);

    if (fromFrame === null || toFrame === null) {
      return null;
    }

    return { fromFrame, toFrame, label: ListenCardModel.text(record["label"]) };
  }

  private static findings(value: unknown): readonly ListenCardFinding[]
  {
    if (!Array.isArray(value)) {
      return [];
    }

    const findings: ListenCardFinding[] = [];

    for (const entry of value) {
      const record = ListenCardModel.record(entry);
      const evidence = record === null ? null : ListenCardModel.text(record["evidence"]);

      if (record === null || evidence === null) {
        continue;
      }

      const className = ListenCardModel.findingClass(record["class"]);
      const location = ListenCardModel.record(record["location"]);

      findings.push({
        id: ListenCardModel.text(record["id"]) ?? `finding-${findings.length}`,
        className,
        evidence,
        confidence: ListenCardModel.number(record["confidence"]),
        fromFrame: location === null ? null : ListenCardModel.number(location["fromFrame"]),
        toFrame: location === null ? null : ListenCardModel.number(location["toFrame"]),
      });
    }

    return findings;
  }

  private static eventWindow(value: unknown): ListenCardEventWindow | null
  {
    const record = ListenCardModel.record(value);

    if (record === null) {
      return null;
    }

    return {
      durationMs: ListenCardModel.number(record["durationMs"]),
      rmsDbfs: ListenCardModel.number(record["rmsDbfs"]),
      peakDbfs: ListenCardModel.number(record["peakDbfs"]),
      attackMs: ListenCardModel.number(record["attackMs"]),
      centroidHz: ListenCardModel.number(record["centroidHz"]),
    };
  }

  private static findingClass(value: unknown): ListenCardFindingClass
  {
    return value === "fault" || value === "contract" ? value : "observation";
  }

  private static parse(text: string | null | undefined): Record<string, unknown> | null
  {
    if (text === null || text === undefined || text.length === 0) {
      return null;
    }

    try {
      return ListenCardModel.record(JSON.parse(text) as unknown);
    } catch {
      return null;
    }
  }

  private static record(value: unknown): Record<string, unknown> | null
  {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
  }

  private static text(value: unknown): string | null
  {
    return typeof value === "string" && value.length > 0 ? value : null;
  }

  private static number(value: unknown): number | null
  {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  private static strings(value: unknown): readonly string[]
  {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
  }
}
