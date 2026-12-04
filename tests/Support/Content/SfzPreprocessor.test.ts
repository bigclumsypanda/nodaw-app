import path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

type Preprocess = (entry: string, options: { readFile: (file: string) => string; resolveInclude: (reference: string) => string; omitIncludes?: string[] }) => string;

async function preprocessor(): Promise<Preprocess>
{
  const module = (await import(pathToFileURL(path.resolve("scripts/content/sfz-preprocessor.mjs")).href)) as { preprocessSfz: Preprocess };

  return module.preprocessSfz;
}

function flatten(preprocess: Preprocess, files: Readonly<Record<string, string>>, omitIncludes: string[] = []): string
{
  return preprocess("kit.sfz", {
    readFile: (file) => files[file] ?? "",
    resolveInclude: (reference) => reference,
    omitIncludes,
  });
}

describe("SFZ preprocessor", () => {
  it("expands defines as sfizz does: shortest defined prefix, first word, two defines on one line, reading order", async () => {
    const preprocess = await preprocessor();

    const files = {
      "kit.sfz": [
        "#define $MIC Top /* block */ ",
        "#define $ART D2     #define $ext flac",
        "<region> sample=$MIC_$ART-01.$ext // comment",
        "#define $MIC Bottom",
        '#include "data/region.txt"',
      ].join("\n"),
      "data/region.txt": "<region> sample=$MIC_$ART-02.$ext",
    };

    expect(flatten(preprocess, files)).toBe("<region> sample=Top_D2-01.flac \n<region> sample=Bottom_D2-02.flac");
  });

  it("reads directives in the middle of a line, after the text before them", async () => {
    const preprocess = await preprocessor();

    const files = {
      "kit.sfz": '<region> #define $KEY 21 lokey=21 hikey=22 #include "sample.txt"',
      "sample.txt": "sample=C$KEY.flac pitch_keycenter=$KEY",
    };

    expect(flatten(preprocess, files)).toBe("<region> \n lokey=21 hikey=22 \nsample=C21.flac pitch_keycenter=21");
  });

  it("leaves out omitted includes and refuses an omission that matches nothing or an undefined variable", async () => {
    const preprocess = await preprocessor();
    const files = { "kit.sfz": '#include "close.txt"\n#include "room.txt"', "close.txt": "<region> key=36", "room.txt": "<region> key=38" };

    expect(flatten(preprocess, files, ["room.txt"])).toBe("<region> key=36");
    expect(() => flatten(preprocess, files, ["lofi.txt"])).toThrow("lofi.txt");
    expect(() => flatten(preprocess, { "kit.sfz": "<region> sample=$MISSING.wav" })).toThrow("$MISSING");
  });
});
