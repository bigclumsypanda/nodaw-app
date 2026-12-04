import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { ArticulationNameMatcher } from "@/Domain/Plugins/Models/ArticulationNameMatcher";
import { PluginArticulationMapCodec } from "@/Domain/Plugins/Models/PluginArticulationMapCodec";
import { ReabankMapBuilder } from "@/Domain/Plugins/Models/ReabankMapBuilder";
import { ReabankParser } from "@/Domain/Plugins/Models/ReabankParser";

const BANKS = `// a comment line
//! g="Example/Strings" n="Ensemble"
//! chase=1,11 m="UACC"
//! id=00000000-0000-4000-8000-000000000001
Bank 64 1 EX - Ensemble

//! c=legato i=legato o=cc:32,20
20 legato
//! c=long i=note-whole o=cc:32,1
1 long
//! c=short-light i=pizz o=cc:32,56
56 pizz
//! c=short-dark i=pizz-bartok o=cc:32,57
57 bartok pizz
//! c=long i=trill-maj2 o=cc:32,71
71 trill M2
//! c=long o=pitch:-8192
90 bend down
//! f=hidden o=cc:32,99
99 hidden one

//! g="Example/Guitar"
Bank * * EX - Guitar
//! o=note:24/note:36,1
1 sustain
//! o=note-hold:25,90
2 Palm Mute
//! o=-program@3:5/cc@2:1,100
3 harmonics
//! o=@4
4 trem
//! o=art:1/cc:7,0%3
5 odd one

//! g="Example/Strings" n="Ensemble (copy)" clone=00000000-0000-4000-8000-000000000001
Bank 64 9 EX - Copy
`;

describe("ReabankParser", () => {
  it("reads banks, their articulations and the events NoDAW plays", () => {
    const [strings, guitar, copy] = ReabankParser.parse(BANKS);

    expect(copy?.articulations).toEqual(strings?.articulations);
    expect(strings).toMatchObject({ name: "Ensemble", group: "Example/Strings" });
    expect(strings?.articulations.map((articulation) => articulation.name)).toEqual(["legato", "long", "pizz", "bartok pizz", "trill M2", "bend down"]);
    expect(strings?.articulations[2]).toEqual({ program: 56, name: "pizz", icon: "pizz", outputs: [{ type: "cc", controller: 32, value: 56, channel: 0 }], skipped: 0 });
    expect(strings?.articulations[5]).toMatchObject({ outputs: [], skipped: 1 });

    expect(guitar?.name).toBe("EX - Guitar");

    expect(guitar?.articulations.map((articulation) => articulation.outputs)).toEqual([
      [{ type: "note", key: 24, velocity: 127, channel: 0, hold: false }, { type: "note", key: 36, velocity: 1, channel: 0, hold: false }],
      [{ type: "note", key: 25, velocity: 90, channel: 0, hold: true }],
      [{ type: "program", program: 5, channel: 2 }, { type: "cc", controller: 1, value: 100, channel: 1 }, { type: "route", channel: 1 }],
      [{ type: "route", channel: 3 }],
      [],
    ]);

    expect(guitar?.articulations[4]?.skipped).toBe(2);
  });

  it("maps a bank's articulations onto NoDAW's names and reports the rest", () => {
    const [strings, guitar] = ReabankParser.parse(BANKS);
    const built = ReabankMapBuilder.build(strings!);

    expect(Object.keys(built.map.articulations)).toEqual(["legato", "sustain", "pizzicato", "bartok-pizzicato"]);
    expect(built.map).toMatchObject({ defaultName: "legato", source: "reabank" });
    expect(built.unmatched).toEqual(["trill M2", "bend down"]);
    expect(built.skippedEvents).toBe(1);
    expect(Object.keys(ReabankMapBuilder.build(guitar!).map.articulations)).toEqual(["sustain", "palm-mute", "harmonic", "tremolo"]);
    expect(PluginArticulationMapCodec.decode(JSON.parse(JSON.stringify(built.map)))).toEqual(built.map);
  });

  it("matches whole names and synonyms, never half of a name", () => {
    expect(ArticulationNameMatcher.match("Palm Mute")).toBe("palm-mute");
    expect(ArticulationNameMatcher.match("sul pont")).toBe("sul-ponticello");
    expect(ArticulationNameMatcher.match("Col Legno")).toBe("col-legno");
    expect(ArticulationNameMatcher.match("long con sord")).toBeNull();
    expect(ArticulationNameMatcher.match("Short Marcato", "marcato")).toBe("marcato");
  });

  it("leaves out the key an SFZ label names besides the articulation", () => {
    expect(ArticulationNameMatcher.match("C2 Sustain")).toBe("sustain");
    expect(ArticulationNameMatcher.match("C#2 Tremolo")).toBe("tremolo");
    expect(ArticulationNameMatcher.match("Staccato (Db-1)")).toBe("staccato");
    expect(ArticulationNameMatcher.match("D2 Normal Mod Wheel")).toBe("sustain");
    expect(ArticulationNameMatcher.match("E6 Performance Staccato")).toBe("staccato");
    expect(ArticulationNameMatcher.match("D6 Roll")).toBeNull();
  });

  it("refuses a map with names NoDAW does not know or values out of range", () => {
    const map = { articulations: { sustain: { title: "Sus", outputs: [{ type: "note", key: 24, velocity: 100, channel: 0, hold: false }] } }, defaultName: "sustain", source: "manual" };

    expect(() => PluginArticulationMapCodec.decode({ ...map, articulations: { "made-up": map.articulations.sustain } })).toThrow("not an articulation NoDAW knows");
    expect(() => PluginArticulationMapCodec.decode({ ...map, articulations: { sustain: { title: "Sus", outputs: [{ type: "cc", controller: 1, value: 300, channel: 0 }] } } })).toThrow("0..127");
    expect(() => PluginArticulationMapCodec.decode({ ...map, defaultName: "legato" })).toThrow("default articulation");
    expect(() => PluginArticulationMapCodec.decode({ ...map, extra: 1 })).toThrow();
  });

  it("reads Reaticulate's factory file: every bank but the hidden one, clones by path, maps that save", () => {
    const banks = ReabankParser.parse(readFileSync("tests/Support/Reaticulate/Reaticulate-factory.reabank", "utf8"));
    const named = (group: string, name: string) => banks.find((bank) => bank.group === group && bank.name === name);
    const built = banks.map((bank) => ReabankMapBuilder.build(bank).map);

    expect(banks).toHaveLength(217);
    expect(named("Cinematic Series/Studio Strings", "Studio Strings (deprecated)")).toBeUndefined();
    expect(named("Spitfire/Chamber Strings", "V2 Legato Performance")?.articulations).toEqual(named("Spitfire/Chamber Strings", "V1 Legato Performance")?.articulations);
    expect(named("Spitfire/Albion ONE/Legacy", "Brass Low")?.articulations.map((articulation) => articulation.name)).toEqual(["short", "fx1", "fx2"]);
    expect(banks.every((bank) => bank.articulations.length > 0)).toBe(true);
    expect(built.every((map) => PluginArticulationMapCodec.decode(map) !== null)).toBe(true);
    expect(ArticulationNameMatcher.match("fluttered", "tremolo")).toBe("flutter");
  });
});
