use std::path::PathBuf;
use std::sync::Arc;

use nodaw_dsp::analysis::stem_batch::{analyze_stems, StemAnalysisRequest};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::EngineFactories;

fn main() -> Result<(), String> {
    let mut arguments = std::env::args().skip(1);
    let mut input = None;
    let mut content_root = None;

    while let Some(argument) = arguments.next() {
        if argument == "--content" {
            content_root = Some(PathBuf::from(
                arguments.next().ok_or("--content needs a directory")?,
            ));
            continue;
        }

        input = Some(PathBuf::from(argument));
    }

    let input = input.ok_or("usage: stem_measure <stems.json> [--content <dir>]")?;
    let text =
        std::fs::read_to_string(&input).map_err(|error| format!("{}: {error}", input.display()))?;
    let request: StemAnalysisRequest =
        serde_json::from_str(&text).map_err(|error| format!("{}: {error}", input.display()))?;
    let factories = EngineFactories {
        instruments: Arc::new(DefaultInstrumentFactory::exporting(content_root)),
        effects: EngineFactories::default().effects,
    };
    let results = analyze_stems(request, factories)?;

    println!(
        "{}",
        serde_json::to_string(&results).map_err(|error| error.to_string())?
    );

    Ok(())
}
