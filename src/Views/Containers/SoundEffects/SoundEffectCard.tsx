import { AtSign, BookmarkPlus, Download, ListPlus, MoreHorizontal, Play, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { SoundEffectVariants } from "@/Application/SoundEffects/Models/SoundEffectVariants";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/Views/Components/Ui/alert-dialog";
import { Button } from "@/Views/Components/Ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/Views/Components/Ui/dropdown-menu";
import { cn } from "@/Views/Lib/Cn/cn";
import { SOUND_EFFECT_ICONS } from "@/Views/Models/SoundEffects/Config/SoundEffectIcons";
import { SOUND_EFFECT_VARIANT_COLUMNS } from "@/Views/Models/SoundEffects/Config/SoundEffectsViewConfig";
import type { SoundEffectCardProps } from "@/Views/Models/SoundEffects/Interfaces/SoundEffectCardProps";

export function SoundEffectCard({ view, preview, actions, canExport }: SoundEffectCardProps)
{
  const { t } = useTranslation("home");
  const [chosen, setChosen] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const { effect, origin, label } = view;
  const variants = SoundEffectVariants.references(effect);
  const Icon = SOUND_EFFECT_ICONS[origin === "pack" ? "pack" : effect.source.kind];
  const kind = origin === "builtin" || origin === "pack" ? origin : effect.source.kind;
  const meta = [t(`effects.kind.${kind}`), ...(origin === "project" ? [t("effects.projectOnly")] : [])].join(" · ");
  const columns = SOUND_EFFECT_VARIANT_COLUMNS[Math.min(variants.length, 4)] ?? "grid-cols-4";
  const hasMenu = canExport || origin === "project" || origin === "library";

  const play = (index: number): void => {
    setChosen(index);

    if (preview.playing?.name === effect.name && preview.playing.index === index) {
      preview.stop();

      return;
    }

    preview.play(view, index);
  };

  return (
    <article className="flex h-full flex-col gap-3 rounded-xl border bg-background/40 p-4" data-testid={`sound-effect-${effect.name}`}>
      <header className="flex items-start gap-3">
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground/80">
          <Icon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="truncate text-base leading-tight font-semibold">{label}</h3>
          <p className="text-xs text-muted-foreground">{meta}</p>
        </div>
        {hasMenu && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button aria-label={t("effects.more", { name: label })} className="size-8" data-testid={`sound-effect-${effect.name}-menu`} size="icon" variant="ghost">
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canExport && (
                <DropdownMenuItem onSelect={() => actions.export(view, "wav")}>
                  <Download aria-hidden="true" />
                  {t("effects.exportWav")}
                </DropdownMenuItem>
              )}
              {canExport && (
                <DropdownMenuItem onSelect={() => actions.export(view, "mp3")}>
                  <Download aria-hidden="true" />
                  {t("effects.exportMp3")}
                </DropdownMenuItem>
              )}
              {origin === "project" && (
                <DropdownMenuItem data-testid={`sound-effect-${effect.name}-keep`} onSelect={() => actions.keep(view)}>
                  <BookmarkPlus aria-hidden="true" />
                  {t("effects.keep")}
                </DropdownMenuItem>
              )}
              {origin === "library" && <DropdownMenuSeparator />}
              {origin === "library" && (
                <DropdownMenuItem data-testid={`sound-effect-${effect.name}-delete`} variant="destructive" onSelect={() => setDeleting(true)}>
                  <Trash2 aria-hidden="true" />
                  {t("effects.deleteMenu")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>
      <div aria-label={t("effects.variants", { name: label })} className={cn("grid gap-1.5", columns)} role="group">
        {variants.map((reference, index) => {
          const sounding = preview.playing?.name === effect.name && preview.playing.index === index;

          return (
            <Button
              key={reference}
              aria-label={sounding ? t("effects.stop") : t("effects.variant", { index: index + 1 })}
              aria-pressed={chosen === index}
              className={cn("h-8 gap-1.5 tabular-nums", chosen === index && "border-primary/50 bg-primary/10 text-foreground")}
              data-testid={`sound-effect-${effect.name}-variant-${index + 1}`}
              size="sm"
              variant="outline"
              onClick={() => play(index)}
            >
              {sounding ? <Square aria-hidden="true" className="size-3 fill-current" /> : <Play aria-hidden="true" className="size-3 fill-current" />}
              {index + 1}
            </Button>
          );
        })}
      </div>
      <div className="mt-auto grid grid-cols-2 gap-2 pt-1">
        <Button data-testid={`sound-effect-${effect.name}-add`} size="sm" title={t("effects.addToSongHint")} onClick={() => actions.addToSong(view, chosen)}>
          <ListPlus aria-hidden="true" />
          {t("effects.addToSong")}
        </Button>
        <Button data-testid={`sound-effect-${effect.name}-mention`} size="sm" title={t("effects.mentionHint")} variant="outline" onClick={() => actions.mention(view, chosen)}>
          <AtSign aria-hidden="true" />
          {t("effects.mention")}
        </Button>
      </div>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("effects.deleteTitle", { name: label })}</AlertDialogTitle>
            <AlertDialogDescription>{t("effects.deleteDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("effects.cancel")}</AlertDialogCancel>
            <AlertDialogAction data-testid={`sound-effect-${effect.name}-delete-confirm`} onClick={() => actions.remove(view)}>{t("effects.deleteConfirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
