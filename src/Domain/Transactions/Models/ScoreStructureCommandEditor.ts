import type { ChordsLine, LayerDef, MacroDef, Score, TrackDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "../Types/ScoreCommand";
import { ScoreFxCommandEditor } from "./ScoreFxCommandEditor";

export class ScoreStructureCommandEditor
{
  static setChords(score: Score, section: string, variant: string | null, symbols: ReadonlyArray<string>): { score: Score; changed: string[]; error?: string }
  {
    if (symbols.length === 0 || symbols.some((symbol) => symbol.trim() === "")) {
      return { score, changed: [], error: "Chord symbols must be a non-empty list of non-empty symbols." };
    }

    const entry: ChordsLine = { section, variant, symbols: [...symbols], line: 0 };
    const chords = [...score.chords.filter((line) => !(line.section === section && line.variant === variant)), entry];

    return { score: { ...score, chords }, changed: [`chords@${section}${variant === null ? "" : `/${variant}`}`] };
  }

  static setTrack(score: Score, command: Extract<ScoreCommand, { kind: "setTrack" }>): { score: Score; changed: string[]; error?: string }
  {
    const existing = score.tracks.find((track) => track.name === command.track);

    if (existing === undefined) {
      const audio = command.take !== undefined;

      if (command.role === undefined || (!audio && command.sound === undefined)) {
        return { score, changed: [], error: `New track \`${command.track}\` needs \`role\` and a \`sound\` (or a \`take\` and \`stem\` for an audio track).` };
      }

      const track: TrackDef = {
        name: command.track,
        sound: audio ? "" : (command.sound ?? ""),
        take: command.take ?? null,
        role: command.role,
        degrees: command.degrees ?? "mode",
        articulation: command.articulation ?? null,
        chain: command.chain ?? null,
        amp: command.amp ?? null,
        cab: command.cab ?? null,
        line: 0,
      };

      return { score: { ...score, tracks: [...score.tracks, track] }, changed: [`track@${command.track}`] };
    }

    if ((existing.take === null) !== (command.take === undefined) && (command.take !== undefined || command.sound !== undefined)) {
      return {
        score,
        changed: [],
        error: `Track \`${command.track}\` ${existing.take === null ? "plays a sound; an audio track is a new track" : "is an audio track; it plays a take, not a sound"}.`,
      };
    }

    const updated: TrackDef = {
      ...existing,
      sound: command.sound ?? existing.sound,
      take: command.take ?? existing.take,
      role: command.role ?? existing.role,
      degrees: command.degrees ?? existing.degrees,
      articulation: command.articulation === undefined ? existing.articulation : command.articulation,
      chain: command.chain === undefined ? existing.chain : command.chain,
      amp: command.amp === undefined ? existing.amp : command.amp,
      cab: command.cab === undefined ? existing.cab : command.cab,
    };

    return { score: { ...score, tracks: score.tracks.map((track) => (track.name === command.track ? updated : track)) }, changed: [`track@${command.track}`] };
  }

  static removeTrack(score: Score, track: string): { score: Score; changed: string[]; error?: string }
  {
    if (!score.tracks.some((candidate) => candidate.name === track)) {
      return { score, changed: [], error: `Unknown track \`${track}\`.` };
    }

    const layerNames = score.layers.filter((layer) => layer.parent === track).map((layer) => layer.name);
    const names = new Set([track, ...layerNames]);

    return {
      score: {
        ...score,
        tracks: score.tracks.filter((candidate) => candidate.name !== track),
        layers: score.layers.filter((layer) => !names.has(layer.name)),
        clips: score.clips.filter((clip) => !names.has(clip.track)),
        macros: score.macros.filter((macro) => !names.has(macro.track)),
        mix: score.mix.filter((entry) => !names.has(entry.track)),
        automation: score.automation.filter((lane) => !names.has(lane.track)),
        effects: ScoreFxCommandEditor.withoutTracks(score.effects, names),
      },
      changed: [`track@${track}`],
    };
  }

  static moveTrack(score: Score, from: number, to: number): { score: Score; changed: string[]; error?: string }
  {
    const track = score.tracks[from];

    if (track === undefined) {
      return { score, changed: [], error: `No track at index ${from}.` };
    }

    if (from === to) {
      return { score, changed: [], error: `Track \`${track.name}\` is already at index ${to}.` };
    }

    const tracks = [...score.tracks];
    tracks.splice(from, 1);
    tracks.splice(to, 0, track);

    return { score: { ...score, tracks }, changed: [`track@${track.name}`] };
  }

  static setLayer(score: Score, command: Extract<ScoreCommand, { kind: "setLayer" }>): { score: Score; changed: string[]; error?: string }
  {
    if (!score.tracks.some((track) => track.name === command.parent)) {
      return { score, changed: [], error: `Layer parent \`${command.parent}\` is not a track.` };
    }

    const existing = score.layers.find((candidate) => candidate.name === command.name);
    const articulation = command.articulation === undefined ? (existing?.articulation ?? null) : command.articulation;
    const layer: LayerDef = { name: command.name, parent: command.parent, level: command.level, sound: command.sound ?? null, articulation: articulation === "" ? null : articulation, line: 0 };
    const layers = [...score.layers.filter((candidate) => candidate.name !== command.name), layer];

    return { score: { ...score, layers }, changed: [`layer@${command.name}`] };
  }

  static removeLayer(score: Score, name: string): { score: Score; changed: string[]; error?: string }
  {
    if (!score.layers.some((layer) => layer.name === name)) {
      return { score, changed: [], error: `Unknown layer \`${name}\`.` };
    }

    return {
      score: {
        ...score,
        layers: score.layers.filter((layer) => layer.name !== name),
        clips: score.clips.filter((clip) => clip.track !== name),
        macros: score.macros.filter((macro) => macro.track !== name),
        mix: score.mix.filter((entry) => entry.track !== name),
        automation: score.automation.filter((lane) => lane.track !== name),
        effects: ScoreFxCommandEditor.withoutTracks(score.effects, new Set([name])),
      },
      changed: [`layer@${name}`],
    };
  }

  static moveLayer(score: Score, from: number, to: number): { score: Score; changed: string[]; error?: string }
  {
    const layer = score.layers[from];

    if (layer === undefined) {
      return { score, changed: [], error: `No layer at index ${from}.` };
    }

    if (from === to) {
      return { score, changed: [], error: `Layer \`${layer.name}\` is already at index ${to}.` };
    }

    const layers = [...score.layers];
    layers.splice(from, 1);
    layers.splice(to, 0, layer);

    return { score: { ...score, layers }, changed: [`layer@${layer.name}`] };
  }

  static setMacro(score: Score, command: Extract<ScoreCommand, { kind: "setMacro" }>): { score: Score; changed: string[]; error?: string }
  {
    if (command.name.trim() === "" || command.target.trim() === "") {
      return { score, changed: [], error: "A macro needs a non-empty name and target." };
    }

    const mine = score.macros.filter((candidate) => candidate.track === command.track);
    const same = mine.find((candidate) => candidate.name === command.name) ?? mine.find((candidate) => candidate.name.toLowerCase() === command.name.toLowerCase());
    const name = same?.name ?? command.name;

    const macro: MacroDef = {
      track: command.track,
      name,
      target: command.target,
      range: command.range ?? null,
      curve: command.curve ?? null,
      defaultValue: command.defaultValue ?? null,
      line: 0,
    };

    const index = same === undefined ? -1 : score.macros.indexOf(same);
    const macros = index === -1 ? [...score.macros, macro] : score.macros.map((candidate, at) => at === index ? macro : candidate);

    return { score: { ...score, macros }, changed: [`macro@${command.track}.${name}`] };
  }

  static removeMacro(score: Score, track: string, name: string): { score: Score; changed: string[]; error?: string }
  {
    if (!score.macros.some((macro) => macro.track === track && macro.name === name)) {
      return { score, changed: [], error: `Unknown macro \`${track}.${name}\`.` };
    }

    const automation = score.automation.filter((lane) => !(lane.track === track && lane.target === name));

    return { score: { ...score, macros: score.macros.filter((macro) => !(macro.track === track && macro.name === name)), automation }, changed: [`macro@${track}.${name}`] };
  }

  static setFormBars(score: Score, section: string, variant: string | null, occurrence: number, bars: number): { score: Score; changed: string[]; error?: string }
  {
    if (!Number.isInteger(bars) || bars < 1) {
      return { score, changed: [], error: "Form bar counts must be positive whole numbers." };
    }

    const match = score.form.find((entry) => entry.section === section && entry.variant === variant && entry.occurrence === occurrence);

    if (match === undefined) {
      return { score, changed: [], error: `No \`${section}${variant === null ? "" : `/${variant}`}#${occurrence}\` entry in the form.` };
    }

    return {
      score: { ...score, form: score.form.map((entry) => (entry === match ? { ...entry, bars } : entry)) },
      changed: [`form@${section}${variant === null ? "" : `/${variant}`}#${occurrence}`],
    };
  }
}
