use std::path::Path;
use std::time::{Duration, Instant};

use nodaw_plugin_ipc::client::Helper;
use nodaw_plugin_ipc::control::Command;
use nodaw_plugin_ipc::ring::{BlockRequest, RingEvent, Transport};

use super::{spawn, BLOCK, SETTLE_LIMIT, TIMEOUT};

pub fn settle_check(
    binary: &Path,
    bundle: &Path,
    id: &str,
    state: Option<&str>,
) -> Result<(Option<f64>, Option<f64>), String> {
    let started = Instant::now();
    let mut helper = spawn(binary, bundle, id, state)?;
    let fail = |error: nodaw_plugin_ipc::client::HelperError| format!("{error:?}");

    helper
        .request(Command::SetOffline { offline: true }, TIMEOUT)
        .map_err(fail)?;
    helper.request(Command::Activate, TIMEOUT).map_err(fail)?;

    let mut seq = 0u32;
    let mut first = None;
    let mut previous: Option<f32> = None;

    while started.elapsed() < SETTLE_LIMIT {
        let level = probe(&mut helper, &mut seq)?;
        let elapsed = started.elapsed().as_secs_f64() * 1e3;

        if level.is_some() && first.is_none() {
            first = Some(elapsed);
        }

        if let (Some(level), Some(before)) = (level, previous) {
            if (level - before).abs() <= 1.0 {
                helper.shutdown(Duration::from_secs(2));

                return Ok((first, Some(elapsed)));
            }
        }

        previous = level;
        std::thread::sleep(Duration::from_millis(100));
    }

    helper.shutdown(Duration::from_secs(2));

    Ok((first, None))
}

fn probe(helper: &mut Helper, seq: &mut u32) -> Result<Option<f32>, String> {
    let keys = [36i16, 48, 60, 72, 84];
    let mut energy = 0.0f64;
    let mut peak = 0.0f32;
    let mut left = vec![0.0f32; BLOCK];
    let mut right = vec![0.0f32; BLOCK];

    for block in 0..45 {
        let events: Vec<RingEvent> = match block {
            0 => keys
                .iter()
                .map(|key| RingEvent::note_on(0, 1_000 + i32::from(*key), *key, 0.8))
                .collect(),
            22 => keys
                .iter()
                .map(|key| RingEvent::note_off(0, 1_000 + i32::from(*key), *key))
                .collect(),
            _ => Vec::new(),
        };
        let request = BlockRequest {
            seq: *seq,
            position: u64::from(*seq) * BLOCK as u64,
            frames: BLOCK,
            transport: Transport {
                tempo: 120.0,
                beats: 0.0,
                playing: 1,
                ..Transport::default()
            },
            events: &events,
            input: None,
        };

        helper.ring_mut().publish(&request);

        if !helper.ring_mut().wait_collect(
            *seq,
            &mut left,
            &mut right,
            Some(Duration::from_secs(30)),
        ) {
            return Err("a probe block never came back".into());
        }

        *seq += 1;

        for (l, r) in left.iter().zip(&right) {
            peak = peak.max(l.abs()).max(r.abs());
            energy += f64::from(l * l + r * r);
        }
    }

    Ok((peak >= 1e-4)
        .then(|| (10.0 * (energy / (45.0 * BLOCK as f64 * 2.0)).max(1e-24).log10()) as f32))
}
