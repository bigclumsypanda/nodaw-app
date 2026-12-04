import { SendHorizontal } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";

import { AGENT_INQUIRY_LIMITS } from "@/Application/Agents/Config/AgentInquiryConfig";
import { Button } from "@/Views/Components/Ui/button";
import { Input } from "@/Views/Components/Ui/input";
import type { AgentInquiryOwnAnswerProps } from "@/Views/Models/Chat/Interfaces/AgentInquiryOwnAnswerProps";

export function AgentInquiryOwnAnswer({ testId, onSubmit }: AgentInquiryOwnAnswerProps)
{
  const { t } = useTranslation("editor");
  const [text, setText] = useState("");
  const answer = text.trim();

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    if (answer !== "") {
      onSubmit(answer);
    }
  };

  return (
    <form className="flex min-w-0 items-center gap-1.5" onSubmit={submit}>
      <Input
        aria-label={t("chat.inquiry.ownAnswer")}
        className="h-8 text-sm"
        data-testid={`${testId}-own`}
        maxLength={AGENT_INQUIRY_LIMITS.answer}
        placeholder={t("chat.inquiry.ownAnswer")}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <Button aria-label={t("chat.inquiry.send")} className="size-8 shrink-0" data-testid={`${testId}-send`} disabled={answer === ""} size="icon" type="submit" variant="outline">
        <SendHorizontal aria-hidden="true" />
      </Button>
    </form>
  );
}
