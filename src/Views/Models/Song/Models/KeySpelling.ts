import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";

import { TRANSPORT_FLAT_TONICS, TRANSPORT_SHARP_MODES, TRANSPORT_SHARP_TONICS } from "../Config/TransportHeaderConfig";

export class KeySpelling
{
  static tonic(pc: number, mode: string): string
  {
    const names = TRANSPORT_SHARP_MODES.includes(mode) ? TRANSPORT_SHARP_TONICS : TRANSPORT_FLAT_TONICS;

    return names[MidiPitch.pc(pc)] ?? "C";
  }

  static pcOf(tonic: string): number
  {
    return MidiPitch.tonicPc(tonic) ?? 0;
  }
}
