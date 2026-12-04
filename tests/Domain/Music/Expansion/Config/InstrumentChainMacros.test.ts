import { describe, expect, it } from "vitest";

import { INSTRUMENT_CHAIN_IDS, INSTRUMENT_CHAINS } from "@/Application/Audio/Config/InstrumentChainsConfig";
import { InstrumentChainBuilder } from "@/Application/Audio/Models/InstrumentChainBuilder";
import { INSTRUMENT_CHAIN_MACROS } from "@/Domain/Music/Expansion/Config/InstrumentChainMacros";

describe("INSTRUMENT_CHAIN_MACROS", () => {
  it("mirrors the macros every instrument chain binds to a stage", () => {
    const bound = Object.fromEntries(INSTRUMENT_CHAIN_IDS.map((id) => [
      id,
      [...new Set(INSTRUMENT_CHAINS[id].stages.flatMap((stage) => (stage.bindings ?? []).map((binding) => InstrumentChainBuilder.MACRO_TARGETS[binding.macro])))].sort(),
    ]));

    expect(Object.fromEntries(Object.entries(INSTRUMENT_CHAIN_MACROS).map(([id, targets]) => [id, [...targets].sort()]))).toEqual(bound);
  });
});
