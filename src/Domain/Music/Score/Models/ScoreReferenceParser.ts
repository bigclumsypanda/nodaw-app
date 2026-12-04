import { REFERENCE_BAND_COUNT, REFERENCE_BAND_RANGE_DB, REFERENCE_CREST_RANGE_DB, REFERENCE_LRA_RANGE_LU, REFERENCE_LUFS_RANGE } from "../../Score/Config/ScoreLimits";
import { SCORE_PATCH_NAME_PATTERN, SCORE_REFERENCE_ASSET_PATTERN } from "../../Score/Config/ScorePatterns";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { ReferenceDef, ScoreDiagnostic } from "../../Score/Types/ScoreAst";

export class ScoreReferenceParser
{
  static parse(stripped: string, line: number, references: ReferenceDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const [, name = "", ...tokens] = stripped.split(/\s+/u);
    const params = new Map(tokens.map((token) => [token.slice(0, token.indexOf("=")), token.slice(token.indexOf("=") + 1)]));
    const problem = ScoreReferenceParser.problem(name, params, references);

    if (problem !== null) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", problem, "Pick the reference file again in the Mix drawer to rewrite this line."));

      return;
    }

    references.push({
      name,
      asset: params.get("asset") ?? null,
      lufs: Number(params.get("lufs")),
      lra: Number(params.get("lra")),
      crestDb: Number(params.get("crest")),
      width: Number(params.get("width")),
      bandsDb: (params.get("bands") ?? "").split(",").map(Number),
      line,
    });
  }

  private static problem(name: string, params: ReadonlyMap<string, string>, references: readonly ReferenceDef[]): string | null
  {
    if (!SCORE_PATCH_NAME_PATTERN.test(name)) {
      return `Invalid reference id \`${name}\`.`;
    }

    if (references.some((reference) => reference.name === name)) {
      return `Duplicate reference id \`${name}\`.`;
    }

    const unknown = [...params.keys()].find((key) => !["asset", "lufs", "lra", "crest", "width", "bands"].includes(key));

    if (unknown !== undefined) {
      return `Unknown reference field \`${unknown}\` (allowed: asset, lufs, lra, crest, width, bands).`;
    }

    const asset = params.get("asset");

    if (asset !== undefined && !SCORE_REFERENCE_ASSET_PATTERN.test(asset)) {
      return `Reference \`${name}\` asset must be a reference-<hash>.wav|flac|ogg|mp3 sample.`;
    }

    const bands = (params.get("bands") ?? "").split(",").map(Number);
    const inRange = (value: number, [low, high]: readonly [number, number]): boolean => Number.isFinite(value) && value >= low && value <= high;

    if (
      !inRange(Number(params.get("lufs")), REFERENCE_LUFS_RANGE) || !inRange(Number(params.get("crest")), REFERENCE_CREST_RANGE_DB) || !inRange(Number(params.get("width")), [0, 1])
      || !inRange(Number(params.get("lra")), REFERENCE_LRA_RANGE_LU)
    ) {
      return `Reference \`${name}\` needs lufs ${REFERENCE_LUFS_RANGE.join("..")}, lra ${REFERENCE_LRA_RANGE_LU.join("..")}, crest ${REFERENCE_CREST_RANGE_DB.join("..")} and width 0..1.`;
    }

    if (bands.length !== REFERENCE_BAND_COUNT || !bands.every((band) => inRange(band, REFERENCE_BAND_RANGE_DB))) {
      return `Reference \`${name}\` needs ${REFERENCE_BAND_COUNT} bands within ${REFERENCE_BAND_RANGE_DB.join("..")} dB.`;
    }

    return null;
  }
}
