use super::PackInstrument;

const MAX_TUNING_STRINGS: usize = 8;
const INSTRUMENT_CHAIN_IDS: [&str; 12] = [
    "guitar-clean",
    "guitar-crunch",
    "guitar-lead",
    "guitar-high-gain",
    "bass-di",
    "bass-amp",
    "epiano",
    "tape-keys",
    "pad-lush",
    "pluck-room",
    "lead-delay",
    "synth-bass",
];

pub(super) fn validate_playing(instrument: &PackInstrument) -> Result<(), String> {
    let id = &instrument.id;

    if let Some([low, high]) = instrument.playable_range {
        if low >= high || high > 127 {
            return Err(format!(
                "instrument `{id}` playableRange must be two ascending MIDI notes"
            ));
        }
    }

    if let Some(tuning) = &instrument.tuning {
        let ascending = tuning.windows(2).all(|pair| pair[0] < pair[1]);

        if tuning.is_empty()
            || tuning.len() > MAX_TUNING_STRINGS
            || !ascending
            || tuning.iter().any(|note| *note > 127)
        {
            return Err(format!(
                "instrument `{id}` tuning must list 1..{MAX_TUNING_STRINGS} ascending MIDI notes"
            ));
        }
    }

    if let Some(chain) = &instrument.default_chain {
        if !INSTRUMENT_CHAIN_IDS.contains(&chain.as_str()) {
            return Err(format!(
                "instrument `{id}` has unknown defaultChain `{chain}`"
            ));
        }
    }

    if let Some(gain) = instrument.chain_gain_db {
        if instrument.default_chain.is_none()
            || !gain.is_finite()
            || !(-24.0..=24.0).contains(&gain)
        {
            return Err(format!(
                "instrument `{id}` chainGainDb belongs to a defaultChain and must be within -24..24"
            ));
        }
    }

    Ok(())
}
