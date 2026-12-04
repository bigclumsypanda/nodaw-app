export interface SoundShelfMatch
{
  readonly words?: readonly string[];
  readonly idPrefixes?: readonly string[];
  readonly primaryRoles?: readonly string[];
  // `SoundPresetCatalog.tierRank`: 0 recorded, 1 modeled, 2 General MIDI, 3 synth, 4 General MIDI synth.
  readonly tiers?: readonly number[];
  readonly kit?: boolean;
  readonly oneShot?: boolean;
}
