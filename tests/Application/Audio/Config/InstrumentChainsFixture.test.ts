import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { INSTRUMENT_CHAIN_IDS } from "@/Application/Audio/Config/InstrumentChainsConfig";
import type { InstrumentChainMacro } from "@/Application/Audio/Interfaces/InstrumentChainMacro";
import { InstrumentChainBuilder } from "@/Application/Audio/Models/InstrumentChainBuilder";

const FIXTURE = path.resolve(__dirname, "instrument-chains.fixture.json");
const TEMPO = 120;

describe("instrument chain fixture", () => {
  it("matches the chain library (regenerate with UPDATE_CHAIN_FIXTURE=1)", () => {
    const expected = {
      chains: INSTRUMENT_CHAIN_IDS.map((id) => {
        const spec = InstrumentChainBuilder.spec(id);
        const macros = Object.keys(spec.macros) as InstrumentChainMacro[];

        return {
          id,
          makeupDb: spec.makeupDb,
          inserts: InstrumentChainBuilder.inserts(id, {}, TEMPO),
          macros: macros.map((macro) => ({
            name: macro,
            min: InstrumentChainBuilder.inserts(id, { [macro]: 0 }, TEMPO),
            max: InstrumentChainBuilder.inserts(id, { [macro]: 1 }, TEMPO),
          })),
        };
      }),
    };

    if (process.env["UPDATE_CHAIN_FIXTURE"] === "1" || !fs.existsSync(FIXTURE)) {
      fs.writeFileSync(FIXTURE, `${JSON.stringify(expected, null, 2)}\n`, "utf8");
    }

    expect(JSON.parse(fs.readFileSync(FIXTURE, "utf8"))).toEqual(expected);
  });
});
