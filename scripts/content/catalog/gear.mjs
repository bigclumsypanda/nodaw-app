const BRUTAL = "Jesters_Brutal_Pack_1.0/Impulses/48kHz";

const brutal = (file, speakers, mics) => ({
  file: `brutal/${BRUTAL}/${file}.wav`,
  name: `4x12 ${speakers.join(" + ")}, ${mics.join(" + ")}`,
  tags: ["4x12", "metal", "rock", ...speakers.map((speaker) => speaker.toLowerCase().replace(/[^a-z0-9]+/gu, "-")), ...mics.map((mic) => mic.toLowerCase())],
});

const lettered = (entries) =>
  entries.map((entry) => {
    const same = entries.filter((other) => other.name === entry.name);

    return same.length === 1 ? entry : { ...entry, name: `${entry.name} ${String.fromCharCode(65 + same.indexOf(entry))}` };
  });

const V30 = "V30";
const DV77 = "DV-77";
const ROCKDRIVER = "Rockdriver Jr";

const volum = (amp, code, channel, character) => ({
  file: `rigs/${amp}/AMP-${code}-${channel}.nam`,
  name: `${amp}, channel ${channel}`,
  tags: ["high-gain", "amp", "di", ...character],
});

export const GEAR_PACKS = [
  {
    id: "cabinets-cc0",
    name: "Cabinet IRs: Jester's Brutal Pack",
    source: "jester-brutal",
    tier: "optional",
    changes: "files renamed after the speakers and microphones they capture; contents unchanged",
    summary: "Fifteen 4x12 guitar cabinet impulse responses (Celestion V30, Rockdriver Jr, Eminence DV-77; SM57, e606 and PDMIC75 mics), CC0.",
    gear: lettered([
      brutal("1_Cookie_Monster", [V30], ["SM57"]),
      brutal("2_Darth_Genocider", [DV77], ["SM57"]),
      brutal("3_Kitten_Slayer", [ROCKDRIVER], ["e606"]),
      brutal("4_Kaiju_Tamer", [ROCKDRIVER, DV77], ["e606", "SM57"]),
      brutal("5_Iceburn_Suicide", [ROCKDRIVER, V30], ["e606", "PDMIC75"]),
      brutal("6_Vertical_Lip_Stabber", [DV77, V30], ["SM57"]),
      brutal("7_Manslaughter_Joe", [V30, DV77], ["PDMIC75", "SM57"]),
      brutal("8_Big_Bubba", [ROCKDRIVER, V30], ["e606", "SM57"]),
      brutal("9_Devils_Cunnilingus", [V30], ["PDMIC75"]),
      brutal("10_October_32th", [DV77], ["SM57"]),
      brutal("11_Wumbo", [ROCKDRIVER], ["SM57"]),
      brutal("12_World_Collider", [V30], ["SM57"]),
      brutal("13_Cannibal_Choir", [DV77], ["SM57"]),
      brutal("14_Cathode_Ray_Fleshburn", [V30], ["SM57"]),
      brutal("15_Impaler_Jim", [DV77], ["SM57"]),
    ]),
  },
  {
    id: "amps-high-gain",
    name: "Amp captures: VoLum high-gain heads",
    source: "volum-amps",
    tier: "optional",
    summary:
      "Fourteen high-gain amp captures (Neural Amp Modeler, amp only): Diezel Herbert, Fryette Deliverance, H&K TriAmp, Soldano SLO100, Marshall JVM, 2204 and JMP, Brunetti, Lichtlaerm, Orange OD120; MIT.",
    changes: "the high-gain stages of VoLum's amp-only captures, renamed after their amp and channel; contents unchanged; VoLum's MIT notice in LICENSE.txt",
    gear: [
      volum("Diezel Herbert Mk1", "Herb", "3", ["metal", "modern", "tight"]),
      volum("Diezel Herbert Mk1", "Herb", "4", ["metal", "modern", "saturated"]),
      volum("Fryette Deliverance 120", "Deli", "3", ["metal", "hard-rock"]),
      volum("Fryette Deliverance 120", "Deli", "4", ["metal", "saturated"]),
      volum("H&K TriAmp Mk2", "Tri2", "4", ["metal", "modern"]),
      volum("H&K TriAmp Mk2", "Tri2", "5", ["metal", "saturated"]),
      volum("Soldano SLO100", "SLO1", "3", ["hard-rock", "metal", "lead"]),
      volum("Marshall JVM 210H OD1", "MJVM", "5", ["hard-rock", "metal"]),
      volum("Marshall JVM 210H OD1", "MJVM", "6", ["metal", "saturated"]),
      volum("Lichtlaerm Prometheus", "Prom", "3", ["metal", "modern"]),
      volum("Brunetti XL 2", "Brun", "3", ["metal", "hard-rock"]),
      volum("Marshall 2204 1982", "2204", "6", ["hard-rock", "classic", "british"]),
      volum("Marshall JMP 2203 1976", "2203", "x", ["hard-rock", "classic", "british", "cranked"]),
      volum("Orange OD120 1975", "OD12", "4", ["hard-rock", "stoner", "doom"]),
    ],
  },
];
