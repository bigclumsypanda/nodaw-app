import { CLIP_PARAM_HINTS, CLIP_PARAMS } from "../../Score/Config/ClipParams";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { ClipKind, ClipLine, ImpliedClip, LayerDef, ScoreDiagnostic, SectionAddress, TrackDef } from "../../Score/Types/ScoreAst";
import { ClipKindParams } from "./ClipKindParams";

export class ClipLineParser
{
  static parseClip(stripped: string, line: number, clips: ClipLine[], implied: ImpliedClip[], diagnostics: ScoreDiagnostic[]): void
  {
    const quotedTokens = ScoreLineReader.tokenizeQuoted(stripped).filter((token) => token.quoted || token.text !== "");
    const tokens = quotedTokens.map((token) => token.text);

    if (tokens.length < 3) {
      diagnostics.push(
        ScoreLineReader.fail(line, 1, "syntax", `Cannot parse line \`${stripped}\`.`, 'Clip lines look like `<track> <section> <kind> [params] ["pattern"]`, e.g. `lead B melody "5 6 | 1\' - 7 6"`.'),
      );

      return;
    }

    const track = tokens[0] ?? "";
    const addrText = tokens[1] ?? "";

    const addrParts = addrText.split(",").map((p) => p.trim()).filter((p) => p !== "");
    const addrs: SectionAddress[] = [];

    for (const part of addrParts) {
      const addr = ScoreLineReader.parseSectionAddress(part);

      if (addr === null) {
        diagnostics.push(ScoreLineReader.fail(line, stripped.indexOf(addrText) + 1, "syntax", `Invalid section address \`${part}\`.`, "Addresses look like `A`, `A#2` or `B/calm`."));

        return;
      }

      addrs.push(addr);
    }

    const kindToken = tokens[2] ?? "";
    let kind: ClipKind | null = null;
    let refTarget: string | null = null;

    if (kindToken.startsWith("@")) {
      kind = "ref";
      refTarget = kindToken.slice(1);
    } else if (
      kindToken === "chord" || kindToken === "line" || kindToken === "melody" || kindToken === "arp" || kindToken === "drums" || kindToken === "notes" || kindToken === "abc" || kindToken === "audio"
      || kindToken === "scratch"
    ) {
      kind = kindToken;
    }

    const params: Record<string, string | number | boolean> = {};
    let pattern: string | null = null;

    for (const { text: token, quoted } of (kind === null ? quotedTokens.slice(2) : quotedTokens.slice(3))) {
      const eq = token.indexOf("=");

      if (eq !== -1 && !quoted) {
        // An own property even for names like `__proto__`, so every written key is checked.
        Object.defineProperty(params, token.slice(0, eq), { value: ScoreLineReader.parseValue(token.slice(eq + 1)), enumerable: true, writable: true, configurable: true });
        continue;
      }

      if (token === "performed") {
        params["performed"] = true;
        continue;
      }

      if (token.startsWith("@") && kind === "ref" && refTarget === null) {
        refTarget = token.slice(1);
        continue;
      }

      if (pattern === null) {
        pattern = token;
        continue;
      }

      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Unexpected token \`${token}\`.`, 'Give at most one bare `"pattern"` per clip line; everything else must be `key=value`.'));
    }

    if (kind !== null) {
      ClipLineParser.checkParams(kind, params, pattern, line, diagnostics);
    }

    if (kind === "ref" && (refTarget === null || refTarget === "")) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Reference clip misses its `@target`.", "Write e.g. `drums B @A fill=every:4`."));

      return;
    }

    if (kind === null) {
      implied.push({ track, addrs, pattern, params, line });

      return;
    }

    for (const addr of addrs) {
      clips.push({ track, section: addr.section, occurrence: addr.occurrence, variant: addr.variant, kind, refTarget, pattern, params, line });
    }
  }

  private static checkParams(kind: ClipKind, params: Readonly<Record<string, string | number | boolean>>, pattern: string | null, line: number, diagnostics: ScoreDiagnostic[]): void
  {
    if (kind === "audio") {
      ClipKindParams.checkAudio(params, pattern, line, diagnostics);

      return;
    }

    if (kind === "scratch") {
      ClipKindParams.checkScratch(params, pattern, line, diagnostics);

      return;
    }

    for (const key of Object.keys(params).filter((name) => !CLIP_PARAMS.has(name))) {
      const known = Object.hasOwn(CLIP_PARAM_HINTS, key) ? CLIP_PARAM_HINTS[key] : undefined;
      const hint = known ?? `Clip parameters are ${[...CLIP_PARAMS].join(", ")}.`;

      diagnostics.push(ScoreLineReader.fail(line, 1, "unknown-param", `Unknown clip parameter \`${key}\`.`, hint));
    }
  }

  static resolveImpliedKinds(implied: ReadonlyArray<ImpliedClip>, tracks: ReadonlyArray<TrackDef>, layers: ReadonlyArray<LayerDef>, clips: ClipLine[], diagnostics: ScoreDiagnostic[]): void
  {
    for (const pending of implied) {
      const audio = tracks.some((track) => track.name === pending.track && track.take !== null);
      const kind = audio ? "audio" : ClipLineParser.kindForRole(ClipLineParser.roleOf(pending.track, tracks, layers));

      if (kind === null) {
        diagnostics.push(
          ScoreLineReader.fail(
            pending.line,
            1,
            "syntax",
            `Clip for track \`${pending.track}\` misses its kind.`,
            "Write `<track> <section> <kind> …` (chord, line, melody, arp, drums, notes, abc), or give the track a role that names one, e.g. `role=drums`.",
          ),
        );

        continue;
      }

      ClipLineParser.checkParams(kind, pending.params, pending.pattern, pending.line, diagnostics);

      for (const addr of pending.addrs) {
        clips.push({
          track: pending.track,
          section: addr.section,
          occurrence: addr.occurrence,
          variant: addr.variant,
          kind,
          refTarget: null,
          pattern: pending.pattern,
          params: pending.params,
          line: pending.line,
        });
      }
    }

    clips.sort((a, b) => a.line - b.line);
  }

  private static roleOf(track: string, tracks: ReadonlyArray<TrackDef>, layers: ReadonlyArray<LayerDef>): string | null
  {
    const direct = tracks.find((t) => t.name === track);

    if (direct !== undefined) {
      return direct.role;
    }

    const layer = layers.find((l) => l.name === track);

    if (layer === undefined) {
      return null;
    }

    return tracks.find((t) => t.name === layer.parent)?.role ?? null;
  }

  private static kindForRole(role: string | null): ClipKind | null
  {
    if (role === "chord" || role === "line" || role === "melody" || role === "arp" || role === "drums" || role === "notes" || role === "abc") {
      return role;
    }

    return null;
  }

  static checkReservedPitch(clips: ReadonlyArray<ClipLine>, diagnostics: ScoreDiagnostic[]): void
  {
    const reserved = /(^|[\s[\]|<>,();*?!.+-])r[1-7](?=$|[\s[\]|<>,();*?!.'+-])/;

    for (const clip of clips) {
      if (clip.pattern === null) {
        continue;
      }

      if (reserved.test(` ${clip.pattern} `)) {
        diagnostics.push(
          ScoreLineReader.fail(clip.line, 1, "reserved-pitch", "Reserved pitch space `rN` is not supported in v1.", "Use mode degrees (`1…7`), chord tones (`c1…cN`) or absolute notes (`d4`)."),
        );
      }
    }
  }
}
