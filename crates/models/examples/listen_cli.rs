use std::io::Read;
use std::path::{Path, PathBuf};

use nodaw_dsp::analysis::{listen_report, spectrum, METHOD_VERSION};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::traits::EngineFactories;
use nodaw_models::pack::{find_model, KIND_PERCEPTION};
use nodaw_models::perception::PerceptionModels;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    plan: RenderPlan,
    from_frame: u64,
    to_frame: u64,
    #[serde(default)]
    pre_roll_frames: Option<u64>,
    #[serde(default)]
    period_frames: Option<u64>,
    #[serde(default)]
    describe: Option<Vec<String>>,
}

const WAVEFORM_COLUMNS: usize = 512;

fn main() -> Result<(), String> {
    let root = PathBuf::from(
        std::env::args()
            .nth(1)
            .ok_or("usage: listen_cli <content root> < request.json")?,
    );
    let mut text = String::new();

    std::io::stdin()
        .read_to_string(&mut text)
        .map_err(|error| error.to_string())?;

    let request: Request =
        serde_json::from_str(&text).map_err(|error| format!("invalid request: {error}"))?;
    let pre_roll = request.pre_roll_frames.unwrap_or(0);
    let factories = EngineFactories {
        instruments: std::sync::Arc::new(DefaultInstrumentFactory::exporting(Some(root.clone()))),
        effects: EngineFactories::default().effects,
    };
    let samples = nodaw_dsp::analysis::render_range_with_factories(
        &request.plan,
        request.from_frame,
        request.to_frame,
        pre_roll,
        factories,
    )?;
    let analysis = spectrum::analyze(&samples, 48_000.0);
    let range = listen_report::ListenRange {
        from_frame: request.from_frame,
        to_frame: request.to_frame,
        pre_roll_frames: pre_roll,
        period_frames: request.period_frames,
    };
    let waveform: Vec<f32> = spectrum::waveform_envelope(&samples, WAVEFORM_COLUMNS)
        .into_iter()
        .flat_map(|(min, max)| [min, max])
        .collect();
    let perception = request
        .describe
        .as_deref()
        .map(|describe| perceive(&root, &samples, describe));
    let result = serde_json::json!({
        "method": METHOD_VERSION,
        "frames": request.to_frame - request.from_frame,
        "spectrogramPngBase64": "",
        "spectrogramWidth": 0,
        "spectrogramHeight": 0,
        "waveform": waveform,
        "metrics": listen_report::metrics(&samples, &analysis, &range),
        "perception": perception,
    });

    println!("{result}");

    Ok(())
}

fn perceive(root: &Path, samples: &[f32], describe: &[String]) -> serde_json::Value {
    let scored = perception_pack(root).and_then(|pack| {
        let files = find_model(&pack, KIND_PERCEPTION)?.perception_files(&pack)?;

        PerceptionModels::load(&files)?.score(samples, describe)
    });

    match scored {
        Ok(scores) => {
            serde_json::json!({ "status": "ok", "aesthetics": scores.aesthetics, "similarity": scores.similarity })
        }
        Err(reason) => serde_json::json!({ "status": "unavailable", "reason": reason }),
    }
}

fn perception_pack(root: &Path) -> Result<PathBuf, String> {
    let entries = std::fs::read_dir(root)
        .map_err(|error| format!("cannot read {}: {error}", root.display()))?;

    entries
        .flatten()
        .map(|entry| entry.path())
        .find(|path| find_model(path, KIND_PERCEPTION).is_ok())
        .ok_or_else(|| "no perception model pack is installed".to_owned())
}
