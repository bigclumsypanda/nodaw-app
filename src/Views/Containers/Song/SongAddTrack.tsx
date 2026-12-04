import { FileAudio, FolderOpen, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ROLE_INSTRUMENTS } from "@/Application/Instruments/Config/InstrumentsConfig";
import { AudioTrackPlacer } from "@/Application/Projects/Takes/Models/AudioTrackPlacer";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";
import { InstrumentIcon } from "@/Views/Components/Instruments/InstrumentIcon";
import { Button } from "@/Views/Components/Ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/Views/Components/Ui/dropdown-menu";
import { useInstrumentLabels } from "@/Views/Hooks/Instruments/useInstrumentLabels";
import { cn } from "@/Views/Lib/Cn/cn";
import { SONG_NEW_TRACK_ROLES } from "@/Views/Models/Song/Config/SongNewTrackRoles";
import { AudioTrackPlacementNote } from "@/Views/Models/Song/Models/AudioTrackPlacementNote";
import { SongRolePalette } from "@/Views/Models/Song/Models/SongRolePalette";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { useNotifications } from "@/Views/Providers/Notifications/notifications-context";
import type { TakeClipsContextValue } from "@/Views/Providers/TakeClips/Interfaces/TakeClipsContextValue";
import { useTakeClips } from "@/Views/Providers/TakeClips/take-clips-context";

interface SongAddTrackProps
{
  readonly section: string | null;
  readonly audio: boolean;
  readonly onAddInstrument: (role: string) => void;
}

export function SongAddTrack({ section, audio: offersAudio, onAddInstrument }: SongAddTrackProps)
{
  const { t } = useTranslation("home");
  const labels = useInstrumentLabels();
  const { locked } = useEditLock();
  const takes = useTakeClips();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" data-testid="song-add-track" disabled={locked} size="sm" type="button" variant="ghost">
          <Plus aria-hidden="true" className="size-3.5" />
          {t("bootstrap.addTrack.button")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        <DropdownMenuLabel className="text-xs text-muted-foreground">{t("bootstrap.addTrack.instrument")}</DropdownMenuLabel>
        <div className="grid grid-cols-4 gap-1 px-1 pb-1">
          {SONG_NEW_TRACK_ROLES.map((role) => {
            const tone = SongRolePalette.tone(role);

            return (
              <DropdownMenuItem
                key={role}
                className="flex-col gap-1.5 px-1 py-2 text-xs"
                data-testid={`song-add-track-${role}`}
                onSelect={() => onAddInstrument(role)}
              >
                <span aria-hidden="true" className={cn("flex size-9 items-center justify-center rounded-lg border", tone.block, tone.note)}>
                  <InstrumentIcon className="size-5" instrument={ROLE_INSTRUMENTS[role] ?? "synth"} />
                </span>
                {labels.role(role)}
              </DropdownMenuItem>
            );
          })}
        </div>
        <p className="px-2 pb-1.5 text-[11px] text-muted-foreground">{t("bootstrap.addTrack.instrumentHint")}</p>
        {takes !== null && offersAudio && <AddAudioItems section={section} takes={takes} />}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AddAudioItems({ takes, section }: { readonly takes: TakeClipsContextValue; readonly section: string | null })
{
  const { t } = useTranslation("home");
  const { notify } = useNotifications();
  const audio = (takes.files.current()?.files ?? []).filter((file) => WorkspaceFiles.isAudio(file));

  const place = (files: readonly WorkspaceFile[]): void => {
    const { error } = AudioTrackPlacer.place(takes.files, files, section);

    if (error !== null) {
      notify(AudioTrackPlacementNote.of(error, takes.files.editLock.state().agent, (key) => t(key)), { tone: "error" });
    }
  };

  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-xs text-muted-foreground">{t("bootstrap.addAudioTrack.projectFiles")}</DropdownMenuLabel>
      <div className="max-h-48 overflow-y-auto">
        {audio.map((file) => (
          <DropdownMenuItem key={file.id} data-testid={`song-add-audio-file-${file.id}`} onSelect={() => place([file])}>
            <FileAudio aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
          </DropdownMenuItem>
        ))}
      </div>
      {audio.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("bootstrap.addAudioTrack.noFiles")}</p>}
      <DropdownMenuItem data-testid="song-add-audio-pick" onSelect={() => void takes.pickFiles().then(place)}>
        <FolderOpen aria-hidden="true" />
        {t("bootstrap.addAudioTrack.pick")}
      </DropdownMenuItem>
      <p className="px-2 pt-1 pb-1.5 text-[11px] text-muted-foreground">{t("bootstrap.addAudioTrack.dropHint")}</p>
    </>
  );
}
