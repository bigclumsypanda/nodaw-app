import { ArrowLeftRight, AudioWaveform, ChartSpline, ChevronDown, ChevronUp, Copy, Download, Eraser, Layers, Trash2, X } from "lucide-react";
import { memo } from "react";
import { useTranslation } from "react-i18next";

import { AUTOMATION_TARGET_NAMES } from "@/Domain/Music/Score/Config/AutomationTargets";
import { ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger } from "@/Views/Components/Ui/context-menu";
import type { SongTrackMenuProps } from "@/Views/Models/Song/Interfaces/SongTrackMenuProps";
import { SongAutomationTargetLabel } from "@/Views/Models/Song/Models/SongAutomationTargetLabel";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { useRenderAhead, useRenderAheadSnapshot } from "@/Views/Providers/RenderAhead/render-ahead-context";

export const SongTrackMenu = memo(function SongTrackMenu({
  row,
  canMoveUp,
  canMoveDown,
  canAddLayer,
  onChangeSound,
  onMove,
  onAddLayer,
  onRemoveLayer,
  onClearClips,
  onRemoveTrack,
  onDuplicateTrack,
  onExportTrack,
  onAutomate,
  automated,
  effectTargets,
  targetNames,
}: SongTrackMenuProps) {
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const hasClips = row.cells.some((cell) => cell.kind !== "empty");
  const renderAhead = useRenderAhead();
  const preparing = useRenderAheadSnapshot().mode !== "off";
  const live = renderAhead?.store.liveTracks.liveByUser(row.id) ?? false;

  return (
    <ContextMenuContent className="w-56" data-testid={`song-track-menu-${row.id}`} onCloseAutoFocus={(event) => event.preventDefault()}>
      <ContextMenuItem disabled={locked} onSelect={onChangeSound}>
        <ArrowLeftRight aria-hidden="true" />
        {t("bootstrap.boardChangeSound")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem disabled={locked || !canMoveUp} onSelect={() => onMove(-1)}>
        <ChevronUp aria-hidden="true" />
        {t("bootstrap.boardMoveUp", { name: row.name })}
      </ContextMenuItem>
      <ContextMenuItem disabled={locked || !canMoveDown} onSelect={() => onMove(1)}>
        <ChevronDown aria-hidden="true" />
        {t("bootstrap.boardMoveDown", { name: row.name })}
      </ContextMenuItem>
      {!row.layer && (
        <ContextMenuItem data-testid={`song-track-duplicate-${row.id}`} disabled={locked} onSelect={() => onDuplicateTrack(row.id)}>
          <Copy aria-hidden="true" />
          {t("bootstrap.boardDuplicateTrack", { name: row.name })}
        </ContextMenuItem>
      )}
      {canAddLayer && (
        <ContextMenuItem disabled={locked} onSelect={() => onAddLayer(row.id)}>
          <Layers aria-hidden="true" />
          {t("bootstrap.boardAddLayer", { name: row.name })}
        </ContextMenuItem>
      )}
      <ContextMenuSub>
        <ContextMenuSubTrigger disabled={locked} data-testid={`song-track-automate-${row.id}`}>
          <ChartSpline aria-hidden="true" />
          {t("bootstrap.boardAutomate")}
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          {AUTOMATION_TARGET_NAMES.filter((target) => !automated.includes(target)).map((target) => (
            <ContextMenuItem
              key={target}
              data-testid={`song-track-automate-${row.id}-${target}`}
              onSelect={() => onAutomate(row.id, target)}
            >
              {t(`bootstrap.boardAutomationTargets.${target}`)}
            </ContextMenuItem>
          ))}
          {effectTargets.some((target) => !automated.includes(target)) && (
            <>
              <ContextMenuSeparator />
              <ContextMenuLabel className="text-xs text-muted-foreground">{t("bootstrap.boardAutomationEffects")}</ContextMenuLabel>
              {effectTargets.filter((target) => !automated.includes(target)).map((target) => (
                <ContextMenuItem
                  key={target}
                  data-testid={`song-track-automate-${row.id}-${target}`}
                  onSelect={() => onAutomate(row.id, target)}
                >
                  {t(SongAutomationTargetLabel.of(target, targetNames?.get(target) ?? null).key, SongAutomationTargetLabel.of(target, targetNames?.get(target) ?? null).values)}
                </ContextMenuItem>
              ))}
            </>
          )}
        </ContextMenuSubContent>
      </ContextMenuSub>
      {renderAhead !== null && preparing && (
        <ContextMenuItem
          data-testid={`song-track-keep-live-${row.id}`}
          title={t("bootstrap.renderAhead.keepLiveHint")}
          onSelect={() => void renderAhead.keepLiveByUser(row.id, !live)}
        >
          <AudioWaveform aria-hidden="true" />
          {live ? t("bootstrap.renderAhead.prepareAgain") : t("bootstrap.renderAhead.keepLive")}
        </ContextMenuItem>
      )}
      {onExportTrack !== undefined && !row.layer && (
        <ContextMenuItem data-testid={`song-track-export-${row.id}`} disabled={!hasClips} onSelect={() => onExportTrack(row.id)}>
          <Download aria-hidden="true" />
          {t("bootstrap.boardExportTrack")}
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem disabled={locked || !hasClips} onSelect={() => onClearClips(row.id)}>
        <Eraser aria-hidden="true" />
        {t("bootstrap.boardClearClips", { name: row.name })}
      </ContextMenuItem>
      {row.layer && (
        <ContextMenuItem disabled={locked} variant="destructive" onSelect={() => onRemoveLayer(row.id)}>
          <X aria-hidden="true" />
          {t("bootstrap.boardRemoveLayer", { name: row.name })}
        </ContextMenuItem>
      )}
      {!row.layer && (
        <ContextMenuItem disabled={locked} variant="destructive" onSelect={() => onRemoveTrack(row.id)}>
          <Trash2 aria-hidden="true" />
          {t("bootstrap.boardDeleteTrack", { name: row.name })}
        </ContextMenuItem>
      )}
    </ContextMenuContent>
  );
});
