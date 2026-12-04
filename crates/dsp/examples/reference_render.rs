use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::Instant;

use nodaw_dsp::analysis::{loudness, program, spectrum, true_peak_16x};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::offline::write_wav;
use nodaw_dsp::{
    EngineFactories, OfflineRenderOptions, OfflineRenderer, RenderPlan, SampleFormat,
    INTERNAL_SAMPLE_RATE,
};

const OPTIONS: OfflineRenderOptions = OfflineRenderOptions::SONG_EXPORT;

struct Arguments {
    plan: PathBuf,
    output: PathBuf,
    content_root: Option<PathBuf>,
}

fn parse_arguments() -> Result<Arguments, String> {
    let mut positional = Vec::new();
    let mut content_root = None;
    let mut arguments = std::env::args().skip(1);

    while let Some(argument) = arguments.next() {
        if argument == "--content" {
            content_root = Some(PathBuf::from(
                arguments.next().ok_or("--content needs a directory")?,
            ));
            continue;
        }

        positional.push(PathBuf::from(argument));
    }

    let [plan, output] = <[PathBuf; 2]>::try_from(positional)
        .map_err(|_| "usage: reference_render <plan.json> <out.wav> [--content <dir>]")?;

    Ok(Arguments {
        plan,
        output,
        content_root,
    })
}

fn render(plan: &RenderPlan, content_root: Option<PathBuf>) -> Result<Vec<f32>, String> {
    let factories = EngineFactories {
        instruments: Arc::new(DefaultInstrumentFactory::exporting(content_root)),
        effects: EngineFactories::default().effects,
    };
    let mut renderer = OfflineRenderer::with_factories(plan, OPTIONS, factories)
        .map_err(|error| format!("plan rejected: {error:?}"))?;
    let cancel = AtomicBool::new(false);

    renderer
        .render(&cancel, &mut |_, _| {})
        .map_err(|error| format!("render failed: {error:?}"))
}

fn run() -> Result<serde_json::Value, String> {
    let arguments = parse_arguments()?;
    let text = std::fs::read_to_string(&arguments.plan)
        .map_err(|error| format!("cannot read {}: {error}", arguments.plan.display()))?;
    let plan: RenderPlan =
        serde_json::from_str(&text).map_err(|error| format!("invalid plan: {error}"))?;
    let started = Instant::now();
    let samples = render(&plan, arguments.content_root)?;
    let render_seconds = started.elapsed().as_secs_f64();

    write_wav(
        &arguments.output,
        &samples,
        SampleFormat::I24,
        INTERNAL_SAMPLE_RATE,
    )
    .map_err(|error| format!("cannot write wav: {error:?}"))?;

    let rate = INTERNAL_SAMPLE_RATE as f32;
    let frames = samples.len() / 2;
    let duration_seconds = frames as f64 / f64::from(INTERNAL_SAMPLE_RATE);
    let bands = spectrum::band_energies(&samples, rate);

    Ok(serde_json::json!({
        "frames": frames,
        "durationSeconds": duration_seconds,
        "renderSeconds": render_seconds,
        "realtimeFactor": duration_seconds / render_seconds.max(1e-9),
        "loudness": loudness::measure(&samples, rate).to_json(),
        "loudnessRangeLu": loudness::loudness_range(&samples, rate),
        "truePeak16xDb": loudness::linear_to_db(true_peak_16x(&samples, 2)),
        "program": program::measure(&samples).to_json(),
        "bandsDb": { "low": bands[0], "mid": bands[1], "high": bands[2] },
        "engine": {
            "blockFrames": OPTIONS.block_frames,
            "maxTailSeconds": OPTIONS.max_tail_seconds,
            "sampleRate": INTERNAL_SAMPLE_RATE,
            "analysisMethod": nodaw_dsp::analysis::METHOD_VERSION,
        },
    }))
}

fn main() {
    match run() {
        Ok(report) => println!("{report}"),
        Err(message) => {
            eprintln!("reference_render: {message}");
            std::process::exit(1);
        }
    }
}
