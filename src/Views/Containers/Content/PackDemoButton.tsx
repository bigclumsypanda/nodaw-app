import { Play, Square } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import type { PackDemoButtonProps } from "@/Views/Models/Content/Interfaces/PackDemoButtonProps";

export function PackDemoButton({ id, demo }: PackDemoButtonProps)
{
  const { t } = useTranslation("content");
  const playing = demo.playing === id;
  const label = playing ? t("pack.stopDemo") : t("pack.playDemo");

  return (
    <Button aria-label={label} data-testid={`content-demo-${id}`} size="icon" title={label} variant="ghost" onClick={() => (playing ? demo.stop() : demo.play(id))}>
      {playing ? <Square /> : <Play />}
    </Button>
  );
}
