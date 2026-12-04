import type { StyleCard } from "../Interfaces/StyleCard";

export class StyleCardTemplateWriter
{
  static compose(card: StyleCard, sounds: ReadonlyMap<string, string> = new Map()): string
  {
    const template = card.template;
    const swing = template.swing > 0 ? ` swing=${template.swing}` : "";
    const amount = template.feel.amount === null ? "" : ` feel.amount=${template.feel.amount}`;

    const lines = [
      `song tempo=${template.tempo} key=${template.key} meter=${template.meter}${swing} seed=1 gen=1 feel=${template.feel.name}${amount}`,
      `form ${template.form.join(" ")}`,
    ];

    for (const [section, chords] of Object.entries(template.chords)) {
      lines.push(`chords ${section}: ${chords}`);
    }

    for (const track of template.tracks) {
      lines.push(`track ${track.id} sound=${sounds.get(track.id) ?? track.sound} role=${track.role}${track.chain === undefined ? "" : ` chain=${track.chain}`}`);
    }

    lines.push(...template.clips);
    lines.push(`master profile=${template.mixProfile} reverb=${template.reverb}`);

    return `${lines.join("\n")}\n`;
  }
}
