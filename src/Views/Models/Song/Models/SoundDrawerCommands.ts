import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { TrackChainControl } from "../Types/TrackChainControl";

export class SoundDrawerCommands
{
  static setChain(track: string, chain: string | null): readonly ScoreCommand[]
  {
    return [{ kind: "setTrack", track, chain }];
  }

  static declareChainControl(track: string, control: TrackChainControl, value01: number, takenNames: ReadonlySet<string>): readonly ScoreCommand[]
  {
    const name = SoundDrawerCommands.freeMacroName(control.name, takenNames);

    return [{ kind: "setMacro", track, name, target: control.target, range: "0..1", curve: null, defaultValue: String(Math.round(value01 * 100) / 100) }];
  }

  private static freeMacroName(base: string, takenNames: ReadonlySet<string>): string
  {
    if (!takenNames.has(base)) {
      return base;
    }

    let name = `chain_${base}`;

    for (let suffix = 2; takenNames.has(name); suffix += 1) {
      name = `chain_${base}_${suffix}`;
    }

    return name;
  }

  static setPatch(name: string, text: string): readonly ScoreCommand[]
  {
    return [{ kind: "setPatch", name, text }];
  }

  static declarePatch(track: string, name: string, text: string): readonly ScoreCommand[]
  {
    return [
      { kind: "setPatch", name, text },
      { kind: "setTrack", track, sound: `patch/${name}` },
    ];
  }
}
