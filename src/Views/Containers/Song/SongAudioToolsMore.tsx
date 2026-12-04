import { Check, CopyPlus, Ellipsis, Volume2, VolumeX } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/Views/Components/Ui/dropdown-menu";
import type { SongAudioToolsView } from "@/Views/Models/Song/Interfaces/SongAudioToolsView";

export function SongAudioToolsMore({ view, locked }: { readonly view: SongAudioToolsView; readonly locked: boolean })
{
  const { t } = useTranslation("home");
  const clip = view.clip;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label={t("bootstrap.audioTools.more")} className="hidden size-7 @max-5xl:flex" data-testid="song-audio-more" size="icon" type="button" variant="ghost">
          <Ellipsis aria-hidden="true" className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="text-xs text-muted-foreground">{t("bootstrap.audioTools.snap")}</DropdownMenuLabel>
        {(["bar", "beat"] as const).map((snap) => (
          <DropdownMenuItem key={snap} data-testid={`song-audio-more-snap-${snap}`} onSelect={() => view.onSnap(snap)}>
            <Check aria-hidden="true" className={snap === view.snap ? "opacity-100" : "opacity-0"} />
            {t(`bootstrap.audioTools.snaps.${snap}`)}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={locked || clip?.canDuplicate !== true} onSelect={view.onDuplicate}>
          <CopyPlus aria-hidden="true" />
          {t("bootstrap.audioTools.duplicate")}
          <DropdownMenuShortcut>D</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={locked || clip === null} onSelect={view.onMute}>
          {clip?.muted === true ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
          {t(clip?.muted === true ? "bootstrap.audioTools.unmute" : "bootstrap.audioTools.mute")}
          <DropdownMenuShortcut>0</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
