import { AudioLines, Check, Play, Sparkles, Square } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { AgentSoundCandidate } from "@/Application/Agents/Interfaces/AgentSoundCandidate";
import { AgentInquiryFrame } from "@/Views/Components/Chat/AgentInquiryFrame";
import { AgentInquiryOwnAnswer } from "@/Views/Components/Chat/AgentInquiryOwnAnswer";
import { InstrumentIcon } from "@/Views/Components/Instruments/InstrumentIcon";
import { Button } from "@/Views/Components/Ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import type { AgentSoundOfferCardProps } from "@/Views/Models/Chat/Interfaces/AgentSoundOfferCardProps";

export function AgentSoundOfferCard({ inquiry, audition, onAnswer }: AgentSoundOfferCardProps)
{
  const { t } = useTranslation("editor");
  const [picks, setPicks] = useState<readonly (string | undefined)[]>([]);
  const complete = inquiry.groups.every((_, index) => picks[index] !== undefined);
  const title = inquiry.title === "" ? t("chat.inquiry.soundsTitle") : inquiry.title;
  const hint = audition === null ? t("chat.inquiry.noPlayback") : t("chat.inquiry.soundsHint");

  const listen = (key: string, candidate: AgentSoundCandidate): void => {
    if (audition === null) {
      return;
    }

    if (audition.playing === key) {
      audition.stop();

      return;
    }

    audition.play(key, candidate.plan, candidate.milliseconds);
  };

  const pick = (index: number, sound: string): void => setPicks(inquiry.groups.map((_, other) => (other === index ? sound : picks[other])));
  const use = (): void => onAnswer({ kind: "sounds", picks: inquiry.groups.map((group, index) => ({ part: group.part, sound: picks[index] ?? "" })) });

  return (
    <AgentInquiryFrame hint={hint} icon={AudioLines} testId="agent-sound-offer" title={title}>
      <div className="flex max-h-[45vh] min-w-0 flex-col gap-3 overflow-y-auto">
        {inquiry.groups.map((group, index) => (
          <div key={`${index}-${group.part}`} className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{group.part}</span>
            <ToggleGroup
              aria-label={group.part}
              className="grid w-full grid-cols-1 gap-1.5 @lg:grid-cols-3"
              spacing={1}
              type="single"
              value={picks[index] ?? ""}
              variant="outline"
              onValueChange={(sound) => sound !== "" && pick(index, sound)}
            >
              {group.candidates.map((candidate) => {
                const key = `${inquiry.id}/${group.part}/${candidate.sound}`;
                const sounding = audition?.playing === key;
                const label = t(sounding ? "chat.inquiry.stopListening" : "chat.inquiry.listen", { name: candidate.name });

                return (
                  <div key={candidate.sound} className="flex min-w-0 items-center gap-1">
                    <Button
                      aria-label={label}
                      className="size-8 shrink-0"
                      data-testid={`agent-sound-listen-${candidate.sound}`}
                      disabled={audition === null}
                      size="icon"
                      title={label}
                      type="button"
                      variant={sounding ? "secondary" : "ghost"}
                      onClick={() => listen(key, candidate)}
                    >
                      {sounding ? <Square aria-hidden="true" className="fill-current" /> : <Play aria-hidden="true" />}
                    </Button>
                    <ToggleGroupItem
                      className="group/pick h-auto min-w-0 flex-1 justify-start gap-2 px-2 py-1.5 text-left data-[state=on]:border-primary/50 data-[state=on]:bg-primary/10"
                      data-testid={`agent-sound-pick-${candidate.sound}`}
                      title={candidate.sound}
                      value={candidate.sound}
                    >
                      <InstrumentIcon className="size-4 shrink-0" instrument={candidate.instrument} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm font-normal">{candidate.name}</span>
                        <span className="truncate text-[11px] font-normal text-muted-foreground">{candidate.origin}</span>
                      </span>
                      <Check aria-hidden="true" className="size-3.5 shrink-0 text-primary opacity-0 group-data-[state=on]/pick:opacity-100" />
                    </ToggleGroupItem>
                  </div>
                );
              })}
            </ToggleGroup>
          </div>
        ))}
      </div>
      {audition?.error !== null && audition?.error !== undefined && <p className="text-xs text-destructive">{audition.error}</p>}
      <div className="flex min-w-0 flex-col gap-2 @md:flex-row @md:items-center">
        <div className="min-w-0 flex-1">
          <AgentInquiryOwnAnswer testId="agent-sound-offer" onSubmit={(text) => onAnswer({ kind: "text", text })} />
        </div>
        <Button className="h-8 shrink-0" data-testid="agent-sound-offer-delegate" size="sm" type="button" variant="ghost" onClick={() => onAnswer({ kind: "delegate" })}>
          <Sparkles aria-hidden="true" />
          {t("chat.inquiry.chooseForMe")}
        </Button>
        <Button className="h-8 shrink-0" data-testid="agent-sound-offer-use" disabled={!complete} size="sm" title={complete ? undefined : t("chat.inquiry.pickEach")} type="button" onClick={use}>
          <Check aria-hidden="true" />
          {t("chat.inquiry.useSounds")}
        </Button>
      </div>
    </AgentInquiryFrame>
  );
}
