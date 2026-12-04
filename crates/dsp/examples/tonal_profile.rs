use nodaw_dsp::analysis::tonal;

fn main() -> Result<(), String> {
    let path = std::env::args()
        .nth(1)
        .ok_or("usage: tonal_profile <in.wav>")?;
    let mut reader = hound::WavReader::open(&path).map_err(|error| format!("{path}: {error}"))?;
    let spec = reader.spec();

    if spec.channels != 2
        || spec.sample_rate != 48_000
        || spec.sample_format != hound::SampleFormat::Float
    {
        return Err(format!("{path}: expected 48 kHz stereo 32-bit float"));
    }

    let samples = reader
        .samples::<f32>()
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("{path}: {error}"))?;
    let profile = tonal::profile(&samples, 48_000.0).ok_or_else(|| format!("{path}: silent"))?;

    println!(
        "{}",
        serde_json::to_string(&profile).map_err(|error| error.to_string())?
    );

    Ok(())
}
