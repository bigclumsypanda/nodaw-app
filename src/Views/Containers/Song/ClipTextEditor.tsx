import { Snowflake } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ClipLines } from "@/Domain/Music/Score/Models/ClipLines";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ClipLine, ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { Button } from "@/Views/Components/Ui/button";
import { Textarea } from "@/Views/Components/Ui/textarea";
import { cn } from "@/Views/Lib/Cn/cn";
import { SongScoreCache } from "@/Views/Models/Song/Models/SongScoreCache";
import type { ClipSelection } from "@/Views/Models/Song/Types/ClipSelection";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

const MAX_CLIP_LINE_CHARS = 4_096;

export interface ClipTextEditorProps
{
  readonly score: string;
  readonly selection: ClipSelection;
  readonly projectFiles: ProjectFileService;
  readonly onClose: () => void;
  readonly embedded?: boolean;
}

interface ClipTextAnalysis
{
  readonly message: string;
  readonly next: ClipLine | null;
  readonly diagnostics: readonly ScoreDiagnostic[];
}

function findClip(clips: readonly ClipLine[], selection: ClipSelection): ClipLine | null
{
  return ClipLines.last(clips, (clip) =>
    clip.track === selection.track
    && clip.section === selection.section
    && clip.occurrence === selection.occurrence
    && (clip.variant ?? null) === (selection.variant ?? null)) ?? null;
}

function addressOf(selection: ClipSelection): string
{
  return `${selection.track}@${selection.section}${selection.occurrence === null ? "" : `#${selection.occurrence}`}${selection.variant === null ? "" : `/${selection.variant}`}`;
}

export function ClipTextEditor({ score, selection, projectFiles, onClose, embedded = false }: ClipTextEditorProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const lines = useMemo(() => score.split("\n"), [score]);
  const parsed = useMemo(() => SongScoreCache.parse(score), [score]);
  const expansion = useMemo(() => SongScoreCache.expand(score), [score]);
  const clip = useMemo(() => findClip(parsed.clips, selection), [parsed, selection]);
  const lineNumber = clip?.line ?? null;
  const original = lineNumber === null ? "" : (lines[lineNumber - 1] ?? "");
  const [draft, setDraft] = useState(original);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    setDraft(original);
  }, [original]);

  useEffect(() => {
    setNote(null);
  }, [selection]);

  const analysis = useMemo((): ClipTextAnalysis => {
    if (lineNumber === null) {
      return { message: t("bootstrap.clipEditorNoClip"), next: null, diagnostics: [] };
    }

    if (draft === original) {
      return {
        message: t("bootstrap.clipEditorHint"),
        next: null,
        diagnostics: expansion.diagnostics.filter((diagnostic) => diagnostic.line === lineNumber),
      };
    }

    if (draft.includes("\n")) {
      return { message: t("bootstrap.clipEditorSingleLine"), next: null, diagnostics: [] };
    }

    if (draft.length > MAX_CLIP_LINE_CHARS) {
      return { message: t("bootstrap.clipEditorTooLong", { max: MAX_CLIP_LINE_CHARS }), next: null, diagnostics: [] };
    }

    const nextLines = [...lines];
    nextLines[lineNumber - 1] = draft;
    const nextScore = ScoreParser.parse({ text: nextLines.join("\n") });
    const diagnostics = ExpansionEngine.expand(nextScore).diagnostics.filter((diagnostic) => diagnostic.line === lineNumber);
    const problem = diagnostics[0];

    if (problem !== undefined) {
      return { message: problem.message, next: null, diagnostics };
    }

    const next = findClip(nextScore.clips, selection);

    if (next === null) {
      return { message: t("bootstrap.clipEditorAddress", { track: selection.track, section: selection.section }), next: null, diagnostics };
    }

    return { message: t("bootstrap.clipEditorValid"), next, diagnostics };
  }, [draft, expansion, lineNumber, lines, original, selection, t]);

  const inactiveMacros = useMemo(() => expansion.macros.filter((macro) => macro.track === selection.track && !macro.active), [expansion, selection.track]);

  const valid = analysis.next !== null && draft !== original;

  const apply = (): void => {
    const next = analysis.next;

    if (lineNumber === null || next === null || !valid) {
      return;
    }

    const address = {
      track: selection.track,
      section: selection.section,
      occurrence: selection.occurrence,
      variant: selection.variant,
    };

    const patch = {
      kind: next.kind,
      ...(next.refTarget === null ? {} : { ref: next.refTarget }),
      ...(next.pattern === null ? {} : { pattern: next.pattern }),
      params: next.params,
    };

    if (clip !== null && selection.occurrence !== null) {
      const removed = Object.keys(clip.params).filter((key) => !(key in next.params));

      if (removed.length > 0) {
        setNote(t("bootstrap.clipEditorNoParamRemoval", { params: removed.join(", ") }));

        return;
      }

      const outcome = projectFiles.applyScoreTransaction([{ kind: "setClip", address, patch }], { source: "user" });

      setNote(outcome.ok ? t("bootstrap.clipEditorApplied") : outcome.error);

      return;
    }

    const commands: ScoreCommand[] = [
      { kind: "removeClip", address },
      { kind: "setClip", address, patch },
    ];

    const outcome = projectFiles.applyScoreTransaction(commands, { source: "user" });

    setNote(outcome.ok ? t("bootstrap.clipEditorApplied") : outcome.error);
  };

  const freeze = (): void => {
    if (lineNumber === null) {
      return;
    }

    const outcome = projectFiles.applyScoreTransaction([
      {
        kind: "freezeClip",
        address: {
          track: selection.track,
          section: selection.section,
          occurrence: selection.occurrence,
          variant: selection.variant,
        },
      },
    ], { source: "user" });

    setNote(outcome.ok ? t("bootstrap.clipEditorFrozen") : outcome.error);
  };

  return (
    <div className={cn("flex flex-col gap-2 rounded-md border border-border/60 p-3", embedded && "min-h-0 flex-1 rounded-none border-0 p-0")} data-testid="clip-editor">
      {!embedded && (
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium">{t("bootstrap.clipEditorTitle")}</span>
          <span className="font-mono text-[10px] text-muted-foreground">{addressOf(selection)}</span>
        </div>
      )}
      {lineNumber === null && <p className="text-xs text-muted-foreground">{t("bootstrap.clipEditorNoClip")}</p>}
      {lineNumber !== null && (
        <Textarea
          aria-label={t("bootstrap.clipEditorTitle")}
          className={cn("font-mono text-[13px] leading-relaxed", embedded ? "min-h-20 flex-1 resize-none" : "min-h-16")}
          readOnly={locked}
          spellCheck={false}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      )}
      <div className="flex items-start gap-3">
        {lineNumber !== null && (
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs">
            <p className={cn("text-muted-foreground", valid && "text-success")} data-testid="clip-editor-validation">
              {analysis.message}
            </p>
            {analysis.diagnostics.length > 0 && (
              <ul className="flex flex-col gap-0.5" data-testid="clip-editor-diagnostics">
                {analysis.diagnostics.map((diagnostic, index) => (
                  <li key={`${diagnostic.line}:${diagnostic.code}:${index}`} className="text-warning">
                    {diagnostic.message} <span className="text-muted-foreground">{diagnostic.hint}</span>
                  </li>
                ))}
              </ul>
            )}
            {inactiveMacros.length > 0 && (
              <p className="text-warning" data-testid="clip-editor-inactive-macros">
                {t("bootstrap.clipDrawerInactiveMacros", { macros: inactiveMacros.map((macro) => `${macro.track}.${macro.name}`).join(", ") })}
              </p>
            )}
            {note !== null && (
              <p className="text-warning" data-testid="clip-editor-note">
                {note}
              </p>
            )}
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <Button disabled={locked || lineNumber === null} size="sm" variant="outline" onClick={freeze}>
            <Snowflake aria-hidden="true" data-icon="inline-start" />
            {t("bootstrap.clipEditorFreeze")}
          </Button>
          <Button disabled={locked || !valid} size="sm" onClick={apply}>
            {t("bootstrap.clipEditorApply")}
          </Button>
          {!embedded && (
            <Button size="sm" variant="ghost" onClick={onClose}>
              {t("bootstrap.clipEditorClose")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
