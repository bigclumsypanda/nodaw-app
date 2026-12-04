import type { DxBankImport } from "@/Application/Audio/Interfaces/DxBankImport";

import { DxRecipePrinter } from "./DxRecipePrinter";
import { DxSysexParser } from "./DxSysexParser";

export class DxBankImporter
{
  private static readonly MAX_NAME = 64;

  static sounds(bankName: string, bytes: Uint8Array): DxBankImport
  {
    const parsed = DxSysexParser.parse(bytes);

    if (!parsed.ok) {
      return parsed;
    }

    const bank = DxBankImporter.slug(bankName) || "bank";

    const sounds = parsed.voices.map((voice, index) => {
      const number = String(index + 1).padStart(2, "0");
      const voiceSlug = DxBankImporter.slug(voice.name);
      const name = voiceSlug === "" ? `${bank}-${number}` : `${bank}-${number}-${voiceSlug}`;

      return { name: name.slice(0, DxBankImporter.MAX_NAME).replace(/-+$/u, ""), text: DxRecipePrinter.print(voice.params) };
    });

    return { ok: true, sounds };
  }

  private static slug(text: string): string
  {
    return text.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 24);
  }
}
