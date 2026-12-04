import { FALLBACK_INSTRUMENT, INSTRUMENT_FAMILY, ROLE_INSTRUMENTS } from "../Config/InstrumentsConfig";
import { INSTRUMENT_BROAD_WORDS, INSTRUMENT_CONTEXTS, INSTRUMENT_NOUNS, INSTRUMENT_PHRASES, INSTRUMENT_WEAK_WORDS } from "../Config/InstrumentWordsConfig";
import type { InstrumentSource } from "../Interfaces/InstrumentSource";
import type { Instrument } from "../Types/Instrument";
import type { InstrumentFamily } from "../Types/InstrumentFamily";

export class InstrumentRecognizer
{
  private static readonly memo = new Map<string, Instrument | null>();

  static of(source: InstrumentSource): Instrument
  {
    return InstrumentRecognizer.named(source) ?? InstrumentRecognizer.ofRole(source.role ?? "");
  }

  static named(source: Omit<InstrumentSource, "role">): Instrument | null
  {
    const key = `${source.kit === true ? "kit" : ""}\u0000${source.texts.join("\u0000")}`;
    const known = InstrumentRecognizer.memo.get(key);

    if (known !== undefined) {
      return known;
    }

    const instrument = InstrumentRecognizer.read(source.texts.map((text) => InstrumentRecognizer.words(text)), source.kit === true);

    InstrumentRecognizer.memo.set(key, instrument);

    return instrument;
  }

  static ofRole(role: string): Instrument
  {
    return ROLE_INSTRUMENTS[role] ?? FALLBACK_INSTRUMENT;
  }

  static family(instrument: Instrument): InstrumentFamily
  {
    return INSTRUMENT_FAMILY[instrument];
  }

  private static read(texts: readonly (readonly string[])[], kit: boolean): Instrument | null
  {
    const [name = [], ...rest] = texts;
    const all = texts.flat();
    const own = InstrumentRecognizer.noun(name, all) ?? InstrumentRecognizer.broad(name, all, false);

    if (own !== null) {
      return own;
    }

    if (kit) {
      return "drum-kit";
    }

    for (const words of rest) {
      const noun = InstrumentRecognizer.noun(words, all);

      if (noun !== null) {
        return noun;
      }
    }

    return InstrumentRecognizer.broad(all, all, true);
  }

  private static noun(words: readonly string[], context: readonly string[]): Instrument | null
  {
    for (const [at, word] of words.entries()) {
      const phrase = InstrumentRecognizer.lookup(INSTRUMENT_PHRASES, `${word} ${words[at + 1] ?? ""}`);

      if (phrase !== undefined) {
        return InstrumentRecognizer.narrow(phrase, context);
      }
    }

    for (const word of words) {
      const noun = InstrumentRecognizer.lookup(INSTRUMENT_NOUNS, word);

      if (noun !== undefined) {
        return noun;
      }
    }

    return null;
  }

  private static broad(words: readonly string[], context: readonly string[], weak: boolean): Instrument | null
  {
    const broad = words.filter((word) => InstrumentRecognizer.lookup(INSTRUMENT_BROAD_WORDS, word) !== undefined);
    const chosen = broad.find((word) => !INSTRUMENT_WEAK_WORDS.has(word)) ?? (weak ? broad[0] : undefined);

    if (chosen === undefined) {
      return null;
    }

    const instrument = InstrumentRecognizer.lookup(INSTRUMENT_BROAD_WORDS, chosen);

    return instrument === undefined ? null : InstrumentRecognizer.narrow(instrument, context);
  }

  private static narrow(instrument: Instrument, context: readonly string[]): Instrument
  {
    const narrower = INSTRUMENT_CONTEXTS[instrument]?.find((rule) => rule.words.some((word) => context.includes(word)));

    return narrower?.instrument ?? instrument;
  }

  private static lookup(table: Readonly<Record<string, Instrument>>, word: string): Instrument | undefined
  {
    return Object.hasOwn(table, word) ? table[word] : undefined;
  }

  private static words(text: string): string[]
  {
    const spaced = text.replace(/([a-z])([A-Z])/gu, "$1 $2").replace(/([a-zA-Z])([0-9])/gu, "$1 $2").replace(/([0-9])([a-zA-Z])/gu, "$1 $2");

    return spaced.toLowerCase().split(/[^a-z0-9]+/u).filter((token) => token !== "").map((token) => InstrumentRecognizer.word(token));
  }

  private static word(token: string): string
  {
    if (InstrumentRecognizer.listed(token) || token.length <= 3 || !token.endsWith("s")) {
      return token;
    }

    const singular = token.slice(0, -1);

    if (InstrumentRecognizer.listed(singular)) {
      return singular;
    }

    return token.endsWith("es") ? token.slice(0, -2) : token;
  }

  private static listed(word: string): boolean
  {
    return Object.hasOwn(INSTRUMENT_NOUNS, word) || Object.hasOwn(INSTRUMENT_BROAD_WORDS, word);
  }
}
