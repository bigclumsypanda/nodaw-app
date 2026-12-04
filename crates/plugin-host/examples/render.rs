use std::path::PathBuf;
use std::time::{Duration, Instant};

use nodaw_plugin_ipc::client::{default_ring_dir, Helper};
use nodaw_plugin_ipc::control::{Command, Reply};
use nodaw_plugin_ipc::ring::{BlockRequest, RingEvent, Transport};

const BLOCK: usize = 256;
const SECONDS: usize = 8;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [file, id, out, rest @ ..] = args.as_slice() else {
        return Err("usage: render <file.clap> <plugin id> <out.wav> [--preset <file>] [--key <preset key>] [--effect] [--offline] [--keys 36,38,42] [--wait <ms>] [--dump-state <file>] [--reset] [--notes-off <block>] [--notes-off-cc 123,120] [--app-order]".into());
    };
    let preset = rest
        .iter()
        .position(|arg| arg == "--preset")
        .and_then(|index| rest.get(index + 1));
    let key = rest
        .iter()
        .position(|arg| arg == "--key")
        .and_then(|index| rest.get(index + 1));
    let keys: Option<Vec<i16>> = rest
        .iter()
        .position(|arg| arg == "--keys")
        .and_then(|index| rest.get(index + 1))
        .map(|list| list.split(',').filter_map(|key| key.parse().ok()).collect());
    let wait: u64 = rest
        .iter()
        .position(|arg| arg == "--wait")
        .and_then(|index| rest.get(index + 1))
        .and_then(|ms| ms.parse().ok())
        .unwrap_or(0);
    let dump_state = rest
        .iter()
        .position(|arg| arg == "--dump-state")
        .and_then(|index| rest.get(index + 1));
    let effect = rest.iter().any(|arg| arg == "--effect");
    let offline = rest.iter().any(|arg| arg == "--offline");
    let binary = std::env::current_exe()?
        .parent()
        .and_then(|dir| dir.parent())
        .map(|dir| dir.join("nodaw-plugin-host"))
        .ok_or("no helper next to the example")?;
    let started = Instant::now();
    let mut helper = Helper::spawn_for(&binary, &default_ring_dir(), &PathBuf::from(file))?;
    let loaded = helper.load(&PathBuf::from(file), id, Duration::from_secs(30))?;

    let app_order = rest.iter().any(|arg| arg == "--app-order");

    if app_order {
        helper.request(Command::SetOffline { offline }, Duration::from_secs(5))?;
    }

    if preset.is_some() || key.is_some() {
        helper.request(
            Command::LoadPreset {
                file: preset.cloned(),
                key: key.cloned(),
            },
            Duration::from_secs(10),
        )?;
    }

    if let Some(dump) = dump_state {
        if let Reply::State { state: Some(state) } =
            helper.request(Command::GetState, Duration::from_secs(10))?
        {
            use base64::Engine as _;

            std::fs::write(
                dump,
                base64::engine::general_purpose::STANDARD.decode(state)?,
            )?;
        }
    }

    if app_order {
        helper.request(Command::GetParams, Duration::from_secs(5))?;
    } else {
        helper.request(Command::SetOffline { offline }, Duration::from_secs(5))?;
    }

    helper.request(Command::Activate, Duration::from_secs(10))?;

    if rest.iter().any(|arg| arg == "--reset") {
        helper.request(Command::Reset, Duration::from_secs(10))?;
    }

    std::thread::sleep(Duration::from_millis(wait));

    let latency = match helper.request(Command::GetInfo, Duration::from_secs(5))? {
        Reply::Info { latency, .. } => latency,
        _ => 0,
    };

    let load_ms = started.elapsed().as_secs_f64() * 1e3;
    let blocks = SECONDS * 48_000 / BLOCK;
    let mut left = vec![0.0f32; blocks * BLOCK];
    let mut right = vec![0.0f32; blocks * BLOCK];
    let mut late = 0usize;
    let mut worst = Duration::ZERO;
    let period = Duration::from_secs_f64(BLOCK as f64 / 48_000.0);
    let mut next = Instant::now();

    for seq in 0..=blocks as u32 {
        let block = seq as usize;
        let mut events = if effect {
            Vec::new()
        } else {
            chords(block, keys.as_deref())
        };

        let notes_off_at: usize = rest
            .iter()
            .position(|arg| arg == "--notes-off")
            .and_then(|index| rest.get(index + 1))
            .and_then(|text| text.parse().ok())
            .unwrap_or(usize::MAX);
        let controllers: Vec<u8> = rest
            .iter()
            .position(|arg| arg == "--notes-off-cc")
            .and_then(|index| rest.get(index + 1))
            .map_or(vec![123, 120], |list| {
                list.split(',').filter_map(|cc| cc.parse().ok()).collect()
            });

        if block == notes_off_at {
            let off: Vec<RingEvent> = (0u8..16)
                .flat_map(|channel| {
                    controllers
                        .iter()
                        .map(move |controller| RingEvent::midi(0, [0xb0 | channel, *controller, 0]))
                })
                .collect();

            events.splice(0..0, off);
        }
        let input: Vec<f32> = (0..BLOCK)
            .map(|frame| signal(block * BLOCK + frame))
            .collect();
        let callback = Instant::now();

        if block > 0 {
            let range = (block - 1) * BLOCK..block * BLOCK;
            let (head, tail) = (&mut left[range.clone()], &mut right[range]);
            let answered = if offline {
                loop {
                    if helper.ring_mut().wait_collect(
                        seq - 1,
                        head,
                        tail,
                        Some(Duration::from_millis(200)),
                    ) {
                        break true;
                    }

                    if !helper.is_running() {
                        break false;
                    }
                }
            } else {
                helper.ring_mut().collect(seq - 1, head, tail)
            };

            late += usize::from(!answered);

            if !answered && offline {
                eprintln!("the helper stopped at block {}", block - 1);
                break;
            }
        }

        if block < blocks {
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

        worst = worst.max(callback.elapsed());

        if !offline {
            next += period;
            std::thread::sleep(next.saturating_duration_since(Instant::now()));
        }
    }

    for notice in helper.notices() {
        eprintln!("{notice:?}");
    }

    if let Some(status) = helper.exit_status() {
        eprintln!("helper exited: {status}");
    }

    let stats = helper.ring().stats();
    let (busy_ns, processed) = (stats.busy_ns, stats.processed);
    let shutdown = helper.shutdown(Duration::from_secs(2));
    let peak = left
        .iter()
        .chain(&right)
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 48_000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::create(out, spec)?;

    for (left, right) in left.iter().zip(&right) {
        writer.write_sample(*left)?;
        writer.write_sample(*right)?;
    }

    writer.finalize()?;
    println!(
        "{{\"plugin\":\"{id}\",\"params\":{},\"latency\":{},\"loadAndActivateMs\":{load_ms:.0},\"blocks\":{blocks},\"late\":{late},\"callbackMaxUs\":{:.0},\"helperUsPerBlock\":{:.1},\"peak\":{peak:.3},\"shutdown\":\"{shutdown:?}\"}}",
        loaded.params.len(),
        latency,
        worst.as_secs_f64() * 1e6,
        busy_ns as f64 / 1e3 / processed.max(1) as f64,
    );

    Ok(())
}

fn chords(block: usize, keys: Option<&[i16]>) -> Vec<RingEvent> {
    let mut events = Vec::new();
    let start = block * BLOCK;

    for frame in start..start + BLOCK {
        let step = frame / 24_000;
        let offset = (frame - start) as u32;

        for (voice, key) in keys.unwrap_or(&[60, 64, 67]).iter().copied().enumerate() {
            let id = (step * 3 + voice) as i32;
            let key = key + if keys.is_some() { 0 } else { (step % 5) as i16 };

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
