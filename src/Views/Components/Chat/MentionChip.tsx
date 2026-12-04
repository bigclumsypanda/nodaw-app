import { Badge } from "@/Views/Components/Ui/badge";
import { MENTION_FALLBACK_ICON, MENTION_TYPE_ICONS } from "@/Views/Models/Chat/Config/MentionTypeIcons";

export interface MentionChipProps
{
  readonly id: string;
  readonly type: string;
  readonly label: string;
}

export function MentionChip({ id, type, label }: MentionChipProps)
{
  const Icon = MENTION_TYPE_ICONS[type] ?? MENTION_FALLBACK_ICON;

  return (
    <Badge
      variant="secondary"
      title={label}
      data-testid="chat-mention-chip"
      data-mention-type={type}
      data-mention-id={id}
      className="mx-0.5 max-w-full align-middle"
    >
      <Icon aria-hidden="true" data-icon="inline-start" />
      <span className="max-w-80 truncate">{label}</span>
    </Badge>
  );
}
