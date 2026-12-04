import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScoreCommandApplier } from "@/Domain/Transactions/Models/ScoreCommandApplier";

const HEADER = "song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:2\nchords A: I\ntrack keys sound=x role=keys\n";

function audits(text: string): { drawer: string[]; edits: string[] }
{
  const score = ScoreParser.parse({ text });
  const drawer = ExpansionEngine.expand(score).macros.filter((macro) => !macro.active).map((macro) => `${macro.track}.${macro.name}`);

  return { drawer, edits: ScoreCommandApplier.inactiveMacros(score) };
}

describe("MacroActivity", () => {
  it("treats mix and send macros as live without a mix line, in the drawer and the edit results alike", () => {
    const text =
      `${HEADER}keys A chord "1 . 1 ."\nmacro keys.level = mix.level range=-12..6 default=0\nmacro keys.tone = mix.brightness range=0..1 default=0.5\nmacro keys.space = send.space range=0..1 default=0.2\n`;

    expect(audits(text)).toEqual({ drawer: [], edits: [] });
  });

  it("treats drum-kit macros as live on a declared track", () => {
    const text = `${HEADER}track drums sound=drum/kit-trap role=drums\ndrums A drums "k . s ."\nmacro drums.kickDecay = drum.kickDecay range=0..1 default=0.7\n`;

    expect(audits(text)).toEqual({ drawer: [], edits: [] });
  });

  it("reaches a scratch track only through its mix and send macros", () => {
    const text = `${HEADER}track scr role=fx\nscr A scratch "baby" sample=x\nmacro scr.cut = sound.cutoff range=0..1 default=0.5\nmacro scr.level = mix.level range=-6..6 default=0\n`;

    expect(audits(text)).toEqual({ drawer: ["scr.cut"], edits: ["scr.cut"] });
  });

  it("reaches a scratch track's sound only through its own chain and gear", () => {
    const macros = "macro scr.drive = sound.drive range=0..1 default=0.5\nmacro scr.tone = sound.tone range=0..1 default=0.5\nmacro scr.motion = sound.motion range=0..1 default=0.5\n";
    const deck = (track: string): string => `${HEADER}amp plexi = amp-0a1b2c3d-plexi.nam\ncab v30 = cab-0a1b2c3d-v30.wav\n${track}\nscr A scratch "baby" sample=x\n${macros}`;

    expect(audits(deck("track scr sound=synth/warm-pad role=fx")).edits).toEqual(["scr.drive", "scr.tone", "scr.motion"]);
    expect(audits(deck("track scr sound=synth/warm-pad role=fx chain=pad-lush")).edits).toEqual(["scr.tone"]);
    expect(audits(deck("track scr sound=synth/warm-pad role=fx chain=pad-lush amp=none cab=v30"))).toEqual({ drawer: ["scr.drive"], edits: ["scr.drive"] });
    expect(audits(deck("track scr role=fx amp=plexi")).edits).toEqual(["scr.tone", "scr.motion"]);
  });

  it("agrees on generator macros: live notes count, performed notes and clips outside the form do not", () => {
    const macro = "macro keys.energy = gen.density\n";

    expect(audits(`${HEADER}keys A notes "c4:1/4"\n${macro}`)).toEqual({ drawer: [], edits: [] });
    expect(audits(`${HEADER}keys A notes performed "C4@0:1/4:v80"\n${macro}`)).toEqual({ drawer: ["keys.energy"], edits: ["keys.energy"] });
    expect(audits(`${HEADER}keys B chord "1"\n${macro}`)).toEqual({ drawer: ["keys.energy"], edits: ["keys.energy"] });
  });
});
