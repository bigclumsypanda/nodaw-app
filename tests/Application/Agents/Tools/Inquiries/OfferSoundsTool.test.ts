import { describe, expect, it, vi } from "vitest";

import type { AgentSoundInquiry } from "@/Application/Agents/Interfaces/AgentSoundInquiry";
import { AgentInquiries } from "@/Application/Agents/Models/AgentInquiries";
import { MusicToolContext } from "@/Application/Agents/Models/MusicToolContext";
import { OfferSoundsTool } from "@/Application/Agents/Tools/Inquiries/OfferSoundsTool";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { SongScores } from "@test/SongScores";

const CONTEXT = { contextKey: "test", isCurrent: () => true };
const PHRASE = { kind: "notes", pattern: "C4:1/4 E4:1/4 G4:1/4 C5:1/4" };
const GROOVE = { kind: "drums", pattern: "k . s . k k s .", params: { hats: "x*8" } };

function service(): ProjectFileService
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  files.createProject("Offers");
  files.update(SongScores.with(files, "song tempo=128 key=A:minor meter=4/4 seed=3 gen=1\nform A:4\n"), "seed", "test");

  return files;
}

describe("offer_sounds", () => {
  it("offers each candidate with its phrase compiled at the song's tempo and returns the picks per part", async () => {
    const inquiries = new AgentInquiries();
    const tool = OfferSoundsTool.bind(new MusicToolContext({ projectFiles: service() }), inquiries);

    const outcome = tool.handle({
      title: "Sounds for the verse",
      parts: [
        { part: "Lead", role: "lead", clip: PHRASE, candidates: [{ sound: "synth/saw-lead" }, { sound: "synth/square-lead" }] },
        { part: "Drums", role: "drums", clip: GROOVE, candidates: [{ sound: "drum/kit-trap" }] },
      ],
    }, CONTEXT);

    await vi.waitFor(() => expect(inquiries.snapshot()).toHaveLength(1));

    const offer = inquiries.snapshot()[0] as AgentSoundInquiry;
    const lead = offer.groups[0]?.candidates[0];

    expect(offer.title).toBe("Sounds for the verse");
    expect(offer.groups.map((group) => [group.part, group.candidates.map((candidate) => candidate.sound)])).toEqual([["Lead", ["synth/saw-lead", "synth/square-lead"]], ["Drums", ["drum/kit-trap"]]]);
    expect(lead?.plan.tempoMap.bpm).toBe(128);
    expect(lead?.milliseconds).toBeGreaterThan(0);

    inquiries.answer(offer.id, { kind: "sounds", picks: [{ part: "Lead", sound: "synth/square-lead" }, { part: "Drums", sound: "drum/kit-trap" }] });

    await expect(outcome).resolves.toMatchObject({ ok: true, data: { picks: [{ part: "Lead", sound: "synth/square-lead" }, { part: "Drums", sound: "drum/kit-trap" }] } });
  });

  it("takes exactly one offered sound per part, refuses two parts of one name and passes a choice left to it", async () => {
    const inquiries = new AgentInquiries();
    const tool = OfferSoundsTool.bind(new MusicToolContext({ projectFiles: service() }), inquiries);

    const parts = [
      { part: "Rhythm", role: "lead", clip: PHRASE, candidates: [{ sound: "synth/saw-lead" }] },
      { part: "Lead", role: "lead", clip: PHRASE, candidates: [{ sound: "synth/square-lead" }] },
    ];

    expect(OfferSoundsTool.definition.validate({ parts: [parts[0], { ...parts[1], part: "rhythm" }] }).ok).toBe(false);

    const partial = tool.handle({ parts }, CONTEXT);

    await vi.waitFor(() => expect(inquiries.snapshot()).toHaveLength(1));
    inquiries.answer(inquiries.snapshot()[0]?.id ?? "", { kind: "sounds", picks: [{ part: "Rhythm", sound: "synth/saw-lead" }, { part: "Rhythm", sound: "synth/saw-lead" }] });
    await expect(partial).resolves.toMatchObject({ ok: false });

    const delegated = tool.handle({ parts }, CONTEXT);

    await vi.waitFor(() => expect(inquiries.snapshot()).toHaveLength(1));
    inquiries.answer(inquiries.snapshot()[0]?.id ?? "", { kind: "delegate" });
    await expect(delegated).resolves.toMatchObject({ ok: true, data: { delegated: true } });
  });

  it("names the candidate that cannot play instead of offering it", async () => {
    const inquiries = new AgentInquiries();
    const tool = OfferSoundsTool.bind(new MusicToolContext({ projectFiles: service() }), inquiries);

    const unknown = await tool.handle({ parts: [{ part: "Lead", role: "lead", clip: PHRASE, candidates: [{ sound: "synth/saw-lead" }, { sound: "synth/no-such-sound" }] }] }, CONTEXT);
    const plugin = await tool.handle({ parts: [{ part: "Keys", role: "keys", clip: PHRASE, candidates: [{ sound: "plugin/vital/pad" }] }] }, CONTEXT);

    expect(unknown).toMatchObject({ ok: false, error: expect.stringContaining("Lead / synth/no-such-sound") as unknown });
    expect(plugin).toMatchObject({ ok: false, error: expect.stringContaining("Keys / plugin/vital/pad") as unknown });
    expect(inquiries.snapshot()).toEqual([]);
  });

  it("plays a phrase as long as its chords, up to four bars", async () => {
    const inquiries = new AgentInquiries();
    const tool = OfferSoundsTool.bind(new MusicToolContext({ projectFiles: service() }), inquiries);

    void tool.handle({ chords: "i | VI | III | VII", parts: [{ part: "Lead", role: "lead", bars: 2, clip: PHRASE, candidates: [{ sound: "synth/saw-lead" }] }] }, CONTEXT);
    await vi.waitFor(() => expect(inquiries.snapshot()).toHaveLength(1));

    const plan = (inquiries.snapshot()[0] as AgentSoundInquiry).groups[0]?.candidates[0]?.plan;

    expect(plan?.durationFrames).toBe(4 * 4 * (60 / 128) * 48_000);
    expect(OfferSoundsTool.definition.validate({ chords: "i | VI | III | VII | i", parts: [{ part: "Lead", role: "lead", clip: PHRASE, candidates: [{ sound: "synth/saw-lead" }] }] }).ok).toBe(false);
  });

  it("keeps sound ids to the characters a score reference uses", () => {
    const candidate = (sound: string) => ({ parts: [{ part: "Lead", role: "lead", clip: PHRASE, candidates: [{ sound }] }] });

    expect(OfferSoundsTool.definition.validate(candidate("synth/saw-lead\ntrack x")).ok).toBe(false);
    expect(OfferSoundsTool.definition.validate(candidate('synth/saw-lead" role=x')).ok).toBe(false);
    expect(OfferSoundsTool.definition.validate(candidate("synth/saw-lead")).ok).toBe(true);
  });
});
