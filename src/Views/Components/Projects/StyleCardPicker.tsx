import { useState } from "react";
import { useTranslation } from "react-i18next";

import { STYLE_CARDS } from "@/Application/Agents/Config/StyleCardsData";
import { ContentRecommendations } from "@/Application/Content/Models/ContentRecommendations";
import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";
import type { AgentSkillsService } from "@/Application/Projects/Interfaces/AgentSkillsService";
import { Button } from "@/Views/Components/Ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/Views/Components/Ui/dialog";
import { ScrollArea } from "@/Views/Components/Ui/scroll-area";
import { RecommendedPacksDialog } from "@/Views/Containers/App/RecommendedPacksDialog";
import { useContent } from "@/Views/Providers/Content/content-context";

interface StyleCardPickerProps
{
  readonly service: AgentSkillsService;
  readonly projectId: string;
  readonly existing: readonly string[];
  readonly disabled: boolean;
  readonly onAdded: (name: string) => void;
  readonly onError: (message: string) => void;
}

export function StyleCardPicker({ service, projectId, existing, disabled, onAdded, onError }: StyleCardPickerProps)
{
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [recommended, setRecommended] = useState<{ readonly name: string; readonly packs: readonly ContentIndexPack[] }>({ name: "", packs: [] });
  const { catalog } = useContent();

  const add = async (id: string): Promise<void> => {
    const card = STYLE_CARDS.find((entry) => entry.id === id);

    if (card === undefined) {
      return;
    }

    setBusy(id);

    try {
      await service.saveSkill(projectId, {
        name: card.id,
        description: card.description,
        body: card.body,
        enabled: true,
        resources: [],
      });

      setOpen(false);
      onAdded(card.name);
      setRecommended({ name: card.name, packs: ContentRecommendations.forStyle(card, catalog) });
    } catch {
      onError(t("project:skills.saveFailed"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <RecommendedPacksDialog packs={recommended.packs} title={t("content:recommended.styleTitle", { name: recommended.name })} onClose={() => setRecommended({ name: "", packs: [] })} />
      <Dialog open={open} onOpenChange={setOpen}>
        <Button data-testid="style-card-picker-trigger" disabled={disabled} size="sm" type="button" variant="outline" onClick={() => setOpen(true)}>
          {t("project:skills.styleCards")}
        </Button>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("project:skills.styleCardsTitle")}</DialogTitle>
            <DialogDescription>{t("project:skills.styleCardsDescription")}</DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-96">
            <ul className="flex flex-col gap-2 pr-2">
              {STYLE_CARDS.map((card) => {
                const added = existing.includes(card.id);

                return (
                  <li key={card.id} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{card.name}</p>
                      <p className="text-xs text-muted-foreground">{card.description}</p>
                    </div>
                    <Button
                      disabled={added || busy !== null}
                      size="sm"
                      type="button"
                      variant={added ? "ghost" : "default"}
                      onClick={() => void add(card.id)}
                    >
                      {added ? t("project:skills.cardAddedBadge") : t("project:skills.cardAdd")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </>
  );
}
