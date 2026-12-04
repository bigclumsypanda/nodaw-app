export class RelativeTimeLabel
{
  private static readonly STEPS: readonly { readonly unit: Intl.RelativeTimeFormatUnit; readonly seconds: number }[] = [
    { unit: "year", seconds: 31_536_000 },
    { unit: "month", seconds: 2_592_000 },
    { unit: "week", seconds: 604_800 },
    { unit: "day", seconds: 86_400 },
    { unit: "hour", seconds: 3_600 },
    { unit: "minute", seconds: 60 },
  ];

  static format(iso: string, locale: string, now: number = Date.now()): string | null
  {
    const elapsedSeconds = (now - Date.parse(iso)) / 1_000;

    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 60) {
      return null;
    }

    const step = RelativeTimeLabel.STEPS.find((candidate) => elapsedSeconds >= candidate.seconds);

    if (step === undefined) {
      return null;
    }

    const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

    return formatter.format(-Math.floor(elapsedSeconds / step.seconds), step.unit);
  }
}
