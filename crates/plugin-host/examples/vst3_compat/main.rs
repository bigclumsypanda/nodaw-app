use std::path::{Path, PathBuf};

use base64::Engine as _;
use std::time::{Duration, Instant};

use nodaw_plugin_ipc::client::{default_ring_dir, scan, Helper};
use nodaw_plugin_ipc::control::{Command, ParamInfo, PluginInfo, PluginKind, Reply};
use nodaw_plugin_ipc::ring::{BlockRequest, RingEvent, Transport};
use nodaw_plugin_ipc::timeouts::Timeouts;

mod settle;

use settle::settle_check;

const BLOCK: usize = 256;
const SECONDS: usize = 4;
const TIMEOUT: Duration = Duration::from_secs(30);
const SETTLE_LIMIT: Duration = Duration::from_secs(120);

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Outcome {
    bundle: String,
    plugin: String,
    vendor: String,
    kind: String,
    params: usize,
    loads: bool,
    plays: bool,
    offline: bool,
    restores: bool,
    load_ms: f64,
    realtime_peak: f32,
    offline_peak: f32,
    late_blocks: usize,
    keyswitches: Vec<String>,
    first_sound_ms: Option<f64>,
    steady_ms: Option<f64>,
    notes: Vec<String>,
}

impl Outcome {
    fn passed(&self) -> bool {
        self.loads && self.plays && self.offline && self.restores
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [list, out] = args.as_slice() else {
        return Err("usage: vst3_compat <list.txt> <out dir>".into());
    };
    let out = PathBuf::from(out);
    let binary = std::env::current_exe()?
        .parent()
        .and_then(Path::parent)
        .map(|dir| dir.join("nodaw-plugin-host"))
        .ok_or("no helper next to the example")?;

    std::fs::create_dir_all(&out)?;

    let mut outcomes = Vec::new();

    for line in std::fs::read_to_string(list)?
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
    {
        let mut parts = line.split('|');
        let bundle = parts.next().unwrap_or_default();
        let (states, names): (Vec<&str>, Vec<&str>) =
            parts.partition(|part| part.starts_with("state="));
        let state = states
            .first()
            .and_then(|part| part.strip_prefix("state="))
            .map(std::fs::read)
            .transpose()?
            .map(|bytes| base64::engine::general_purpose::STANDARD.encode(bytes));
        let outcome = check(
            &binary,
            Path::new(bundle),
            names.first().copied(),
            state.as_deref(),
            &out,
        );

        eprintln!(
            "{:<32} loads {} plays {} offline {} restores {} {}",
            outcome.plugin,
            outcome.loads,
            outcome.plays,
            outcome.offline,
            outcome.restores,
            outcome.notes.join("; ")
        );
        outcomes.push(outcome);
    }

    std::fs::write(
        out.join("results.json"),
        serde_json::to_string_pretty(&outcomes)?,
    )?;
    std::fs::write(out.join("table.md"), table(&outcomes))?;

    Ok(())
}

fn check(
    binary: &Path,
    bundle: &Path,
    wanted: Option<&str>,
    state: Option<&str>,
    out: &Path,
) -> Outcome {
    let mut outcome = Outcome {
        bundle: bundle
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
        plugin: wanted.unwrap_or_default().to_string(),
        vendor: String::new(),
        kind: String::new(),
        params: 0,
        loads: false,
        plays: false,
        offline: false,
        restores: false,
        load_ms: 0.0,
        realtime_peak: 0.0,
        offline_peak: 0.0,
        late_blocks: 0,
        keyswitches: Vec::new(),
        first_sound_ms: None,
        steady_ms: None,
        notes: Vec::new(),
    };
    let timeouts = Timeouts::for_file(bundle);
    let started = Instant::now();
    let report = match scan(binary, bundle, timeouts.scan) {
        Ok(report) => report,
        Err(error) => {
            outcome.notes.push(format!("scan: {error:?}"));

            return outcome;
        }
    };
    let Some(plugin) = report
        .plugins
        .iter()
        .find(|plugin| wanted.is_none_or(|name| plugin.name == name))
        .cloned()
    else {
        outcome.notes.push("no such plugin in the bundle".into());

        return outcome;
    };

    outcome.plugin = plugin.name.clone();
    outcome.vendor = plugin.vendor.clone();
    outcome.kind = format!("{:?}", plugin.kind).to_lowercase();
    outcome.params = plugin.params.len();

    if let Some(error) = &plugin.error {
        outcome.notes.push(format!("scan detail: {error}"));
    }

    let effect = plugin.kind != PluginKind::Instrument;
    let mut helper = match spawn(binary, bundle, &plugin.id, state) {
        Ok(helper) => helper,
        Err(error) => {
            outcome.notes.push(format!("load: {error}"));

            return outcome;
        }
    };

    outcome.loads = true;
    outcome.load_ms = started.elapsed().as_secs_f64() * 1e3;

    let asked = Instant::now();

    while outcome.keyswitches.is_empty() && asked.elapsed() < Duration::from_secs(5) {
        if let Ok(Reply::Keyswitches { keyswitches }) =
            helper.request(Command::GetKeyswitches, TIMEOUT)
        {
            outcome.keyswitches = keyswitches
                .iter()
                .map(|info| format!("{} ({})", info.title, info.key))
                .collect();
        }

        std::thread::sleep(Duration::from_millis(250));
    }

    match render(&mut helper, effect, false) {
        Ok((left, right, late)) => {
            outcome.realtime_peak = peak(&left, &right);
            outcome.late_blocks = late;
            outcome.plays = sounds(&left, &right);
            write_wav(
                &out.join(format!("{}-realtime.wav", file_name(&plugin.name))),
                &left,
                &right,
            );
        }
        Err(error) => outcome.notes.push(format!("realtime: {error}")),
    }

    let _ = helper.request(Command::Deactivate, TIMEOUT);

    match render(&mut helper, effect, true) {
        Ok((left, right, _)) => {
            outcome.offline_peak = peak(&left, &right);
            outcome.offline = sounds(&left, &right);
            write_wav(
                &out.join(format!("{}-offline.wav", file_name(&plugin.name))),
                &left,
                &right,
            );
        }
        Err(error) => outcome.notes.push(format!("offline: {error}")),
    }

    if !effect {
        match settle_check(binary, bundle, &plugin.id, state) {
            Ok((first, steady)) => {
                outcome.first_sound_ms = first;
                outcome.steady_ms = steady;
            }
            Err(error) => outcome.notes.push(format!("settle: {error}")),
        }
    }

    match restore(binary, bundle, &plugin, &mut helper) {
        Ok(note) => {
            outcome.restores = true;
            outcome.notes.extend(note);
        }
        Err(error) => outcome.notes.push(format!("restore: {error}")),
    }

    helper.shutdown(Duration::from_secs(2));

    if !outcome.plays && outcome.realtime_peak == 0.0 {
        outcome.notes.push("silent or not finite".into());
    }

    outcome
}

fn spawn(binary: &Path, bundle: &Path, id: &str, state: Option<&str>) -> Result<Helper, String> {
    let timeouts = Timeouts::for_file(bundle);
    let mut helper = Helper::spawn_for(binary, &default_ring_dir(), bundle)
        .map_err(|error| format!("{error:?}"))?;

    helper
        .load(bundle, id, timeouts.load)
        .map_err(|error| format!("{error:?}"))?;

    if let Some(state) = state {
        helper
            .request(
                Command::SetState {
                    state: state.to_string(),
                },
                timeouts.state(state.len() / 4 * 3),
            )
            .map_err(|error| format!("{error:?}"))?;
    }

    Ok(helper)
}

fn render(
    helper: &mut Helper,
    effect: bool,
    offline: bool,
) -> Result<(Vec<f32>, Vec<f32>, usize), String> {
    helper
        .request(Command::SetOffline { offline }, TIMEOUT)
        .map_err(|error| format!("{error:?}"))?;
    helper
        .request(Command::Activate, TIMEOUT)
        .map_err(|error| format!("{error:?}"))?;

    let blocks = SECONDS * 48_000 / BLOCK;
    let mut left = vec![0.0f32; blocks * BLOCK];
    let mut right = vec![0.0f32; blocks * BLOCK];
    let period = Duration::from_secs_f64(BLOCK as f64 / 48_000.0);
    let mut next = Instant::now();
    let mut late = 0;

    for seq in 0..=blocks as u32 {
        let block = seq as usize;

        if block > 0 {
            let range = (block - 1) * BLOCK..block * BLOCK;
            let (head, tail) = (&mut left[range.clone()], &mut right[range]);
            let answered = if offline {
                helper
                    .ring_mut()
                    .wait_collect(seq - 1, head, tail, Some(Duration::from_secs(10)))
            } else {
                helper.ring_mut().collect(seq - 1, head, tail)
            };

            late += usize::from(!answered);
        }

        if block < blocks {
            let events = if effect { Vec::new() } else { chords(block) };
            let input: Vec<f32> = (0..BLOCK)
                .map(|frame| signal(block * BLOCK + frame))
                .collect();
            let request = BlockRequest {
                seq,
                position: (block * BLOCK) as u64,
                frames: BLOCK,
                transport: Transport {
                    tempo: 120.0,
                    beats: block as f64 * BLOCK as f64 / 24_000.0,
                    playing: 1,
                    ..Transport::default()
                },
                events: &events,
                input: effect.then_some((&input[..], &input[..])),
            };

            helper.ring_mut().publish(&request);
        }

        if !offline {
            next += period;
            std::thread::sleep(next.saturating_duration_since(Instant::now()));
        }
    }

    if !helper.is_running() {
        return Err("the helper died while rendering".into());
    }

    Ok((left, right, late))
}

fn restore(
    binary: &Path,
    bundle: &Path,
    plugin: &PluginInfo,
    helper: &mut Helper,
) -> Result<Vec<String>, String> {
    if let Some(param) = movable(&plugin.params) {
        helper
            .request(
                Command::SetParam {
                    id: param.id,
                    value: target(param),
                },
                TIMEOUT,
            )
            .map_err(|error| format!("{error:?}"))?;
    }

    let state = match helper
        .request(Command::GetState, TIMEOUT)
        .map_err(|error| format!("{error:?}"))?
    {
        Reply::State { state: Some(state) } => state,
        other => return Err(format!("no state: {other:?}")),
    };
    let original = values(helper)?;
    let mut fresh = spawn(binary, bundle, &plugin.id, None)?;

    fresh
        .request(
            Command::SetState {
                state: state.clone(),
            },
            TIMEOUT,
        )
        .map_err(|error| format!("{error:?}"))?;

    let restored = values(&mut fresh)?;
    let same_state = matches!(fresh.request(Command::GetState, TIMEOUT), Ok(Reply::State { state: Some(again) }) if again == state);

    fresh.shutdown(Duration::from_secs(2));

    let compared: Vec<&ParamInfo> = plugin
        .params
        .iter()
        .filter(|param| param.automatable && !param.hidden)
        .collect();
    let differing: Vec<String> = compared
        .iter()
        .filter(|param| {
            let tolerance = (param.max - param.min).abs() * 0.01 + 1e-9;

            match (original.get(&param.id), restored.get(&param.id)) {
                (Some(before), Some(after)) => (before - after).abs() > tolerance,
                _ => false,
            }
        })
        .map(|param| param.name.clone())
        .collect();

    if differing.is_empty() {
        return Ok(if compared.is_empty() {
            vec!["state loads; no parameter to compare".into()]
        } else {
            Vec::new()
        });
    }

    if same_state {
        return Ok(vec![format!(
            "state identical after reload; {} snapped by the plugin",
            differing.join(", ")
        )]);
    }

    Err(format!(
        "{} of {} parameters differ ({})",
        differing.len(),
        compared.len(),
        differing
            .iter()
            .take(3)
            .cloned()
            .collect::<Vec<_>>()
            .join(", ")
    ))
}

fn values(helper: &mut Helper) -> Result<std::collections::HashMap<u32, f64>, String> {
    match helper
        .request(Command::GetParams, TIMEOUT)
        .map_err(|error| format!("{error:?}"))?
    {
        Reply::Params { params } => Ok(params
            .into_iter()
            .map(|param| (param.id, param.value))
            .collect()),
        other => Err(format!("no params: {other:?}")),
    }
}

fn movable(params: &[ParamInfo]) -> Option<&ParamInfo> {
    params.iter().find(|param| {
        param.automatable
            && !param.hidden
            && param.max > param.min
            && !param.name.to_lowercase().contains("bypass")
    })
}

fn target(param: &ParamInfo) -> f64 {
    let value = param.min + (param.max - param.min) * 0.73;

    if param.stepped {
        value.round()
    } else {
        value
    }
}

fn chords(block: usize) -> Vec<RingEvent> {
    let mut events = Vec::new();
    let start = block * BLOCK;

    for frame in start..start + BLOCK {
        let step = frame / 24_000;
        let offset = (frame - start) as u32;

        for (voice, key) in [60i16, 64, 67].into_iter().enumerate() {
            let id = (step * 3 + voice) as i32;
            let key = key + (step % 5) as i16;

            if frame % 24_000 == 0 {
                events.push(RingEvent::note_on(offset, id, key, 0.8));
            } else if frame % 24_000 == 19_200 {
                events.push(RingEvent::note_off(offset, id, key));
            }
        }
    }

    events
}

fn signal(frame: usize) -> f32 {
    let time = frame as f32 / 48_000.0;
    let burst = if frame % 48_000 < 2_400 {
        ((frame * 7_919) % 1_000) as f32 / 1_000.0 - 0.5
    } else {
        0.0
    };

    (core::f32::consts::TAU * 220.0 * time).sin() * 0.2 + burst * 0.3
}

fn peak(left: &[f32], right: &[f32]) -> f32 {
    left.iter()
        .chain(right)
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

fn sounds(left: &[f32], right: &[f32]) -> bool {
    left.iter().chain(right).all(|sample| sample.is_finite()) && peak(left, right) > 1e-4
}

fn file_name(name: &str) -> String {
    name.chars()
        .map(|char| {
            if char.is_ascii_alphanumeric() {
                char.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect()
}

fn write_wav(path: &Path, left: &[f32], right: &[f32]) {
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 48_000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };

    if let Ok(mut writer) = hound::WavWriter::create(path, spec) {
        for (left, right) in left.iter().zip(right) {
            let _ = writer.write_sample(*left);
            let _ = writer.write_sample(*right);
        }

        let _ = writer.finalize();
    }
}

fn table(outcomes: &[Outcome]) -> String {
    let mark = |passed: bool| if passed { "✅" } else { "❌" };
    let passed = outcomes.iter().filter(|outcome| outcome.passed()).count();
    let mut text = format!(
        "{passed} of {} plugins pass all four checks ({:.0} %).\n\n| Plugin | Vendor | Kind | Loads | Plays | Offline | Restores | Sounds / steady after state (ms) | Keyswitches | Notes |\n|---|---|---|---|---|---|---|---|---|---|\n",
        outcomes.len(),
        100.0 * passed as f64 / outcomes.len().max(1) as f64
    );

    for outcome in outcomes {
        text.push_str(&format!(
            "| {} | {} | {} | {} | {} | {} | {} | {} | {} | {} |\n",
            outcome.plugin,
            outcome.vendor,
            outcome.kind,
            mark(outcome.loads),
            mark(outcome.plays),
            mark(outcome.offline),
            mark(outcome.restores),
            match (outcome.first_sound_ms, outcome.steady_ms) {
                (Some(first), Some(steady)) => format!("{first:.0} / {steady:.0}"),
                (Some(first), None) => format!("{first:.0} / —"),
                _ => "—".into(),
            },
            if outcome.keyswitches.is_empty() {
                "—".into()
            } else {
                outcome.keyswitches.join(", ")
            },
            outcome.notes.join("; ").replace('|', "/")
        ));
    }

    text
}
