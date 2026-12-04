import { Library, Package, Zap } from "lucide-react";
import { type ReactNode, useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { ProjectSoundEffects } from "@/Application/SoundEffects/Models/ProjectSoundEffects";
import { SoundEffectVariants } from "@/Application/SoundEffects/Models/SoundEffectVariants";
import { PageSection } from "@/Views/Components/App/PageSection";
import { WorkspacePage } from "@/Views/Components/App/WorkspacePage";
import { Button } from "@/Views/Components/Ui/button";
import { Input } from "@/Views/Components/Ui/input";
import { SoundEffectCard } from "@/Views/Containers/SoundEffects/SoundEffectCard";
import { SoundEffectMaker } from "@/Views/Containers/SoundEffects/SoundEffectMaker";
import { useSoundEffectActions } from "@/Views/Hooks/SoundEffects/useSoundEffectActions";
import { useSoundEffectList } from "@/Views/Hooks/SoundEffects/useSoundEffectList";
import { useSoundEffectPreview } from "@/Views/Hooks/SoundEffects/useSoundEffectPreview";
import { SOUND_EFFECT_READY_MADE_SHOWN } from "@/Views/Models/SoundEffects/Config/SoundEffectsViewConfig";
import type { SoundEffectsPageProps } from "@/Views/Models/SoundEffects/Interfaces/SoundEffectsPageProps";
import { SoundEffectViews } from "@/Views/Models/SoundEffects/Models/SoundEffectViews";
import { useContent } from "@/Views/Providers/Content/content-context";
import { useNotifications } from "@/Views/Providers/Notifications/notifications-context";

export function SoundEffectsPage({ library, files, session, analysis, generation, onMention, onShowSong, onOpenContent }: SoundEffectsPageProps)
{
  const { t } = useTranslation("home");
  const { notify } = useNotifications();
  const { catalog, getCatalog } = useContent();
  const effects = useSoundEffectList(library);
  const project = useSyncExternalStore((listener) => files.subscribe(listener), () => files.current());
  const [query, setQuery] = useState("");
  const [allReadyMade, setAllReadyMade] = useState(false);
  const words = query.toLowerCase().split(/\s+/u).filter((word) => word !== "");
  const onError = useCallback((message: string) => notify(t("effects.previewFailed", { message }), { tone: "error" }), [notify, t]);
  const preview = useSoundEffectPreview({ session, assets: files.assets, library, content: getCatalog, onError });
  const actions = useSoundEffectActions({ library, files, ...(analysis === undefined ? {} : { analysis }), content: getCatalog, onMention, onShowSong, notify });

  const mine = useMemo(() => SoundEffectViews.mine(effects, project === null ? [] : ProjectSoundEffects.missing(files.assets, effects)), [effects, files, project]);
  const readyMade = useMemo(() => SoundEffectViews.readyMade(catalog), [catalog]);
  const hasPacks = readyMade.some((view) => view.origin === "pack");
  const shownMine = mine.filter((view) => SoundEffectViews.matches(view, words));
  const matchingReadyMade = readyMade.filter((view) => SoundEffectViews.matches(view, words));
  const shownReadyMade = allReadyMade || words.length > 0 ? matchingReadyMade : matchingReadyMade.slice(0, SOUND_EFFECT_READY_MADE_SHOWN);

  const taken = useCallback((): ReadonlySet<string> => {
    const names = [...library.list().flatMap((effect) => [effect.name, ...SoundEffectVariants.soundNames(effect)]), ...files.assets.soundTexts().keys()];

    return new Set(names);
  }, [files, library]);

  const filter = <Input aria-label={t("effects.library.filter")} className="h-8 w-56" placeholder={t("effects.library.filter")} value={query} onChange={(event) => setQuery(event.target.value)} />;

  const card = (view: (typeof mine)[number]): ReactNode => (
    <SoundEffectCard key={`${view.origin}:${view.effect.name}`} actions={actions} canExport={analysis !== undefined} preview={preview} view={view} />
  );

  return (
    <WorkspacePage actions={filter} description={t("effects.description")} icon={Zap} layout="sections" testId="sound-effects-page" title={t("effects.title")}>
      <SoundEffectMaker generation={generation} library={library} taken={taken} onOpenContent={onOpenContent} />
      <PageSection description={t("effects.library.description")} icon={Library} testId="sound-effects-mine" tipTarget="sound-effects-library" title={t("effects.library.title")}>
        {mine.length === 0 && <p className="text-sm text-muted-foreground">{t(catalog.obtainable("sfx-generator") ? "effects.library.empty" : "effects.library.emptyAsk")}</p>}
        {mine.length > 0 && shownMine.length === 0 && <p className="text-sm text-muted-foreground">{t("effects.library.noMatch")}</p>}
        {shownMine.length > 0 && <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">{shownMine.map(card)}</div>}
      </PageSection>
      <PageSection description={t("effects.readyMade.description")} icon={Package} testId="sound-effects-ready-made" title={t("effects.readyMade.title")}>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">{shownReadyMade.map(card)}</div>
        {shownReadyMade.length < matchingReadyMade.length && (
          <div>
            <Button size="sm" variant="outline" onClick={() => setAllReadyMade(true)}>{t("effects.readyMade.showAll", { count: matchingReadyMade.length })}</Button>
          </div>
        )}
        {!hasPacks && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 px-4 py-3">
            <p className="flex-1 text-sm text-muted-foreground">{t("effects.readyMade.morePacks")}</p>
            <Button size="sm" variant="outline" onClick={onOpenContent}>{t("effects.readyMade.getPacks")}</Button>
          </div>
        )}
      </PageSection>
    </WorkspacePage>
  );
}
