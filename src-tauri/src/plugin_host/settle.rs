use std::sync::atomic::Ordering;
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};

use nodaw_plugin_ipc::ring::{BlockRequest, Published, RingEvent, RingProducer, Transport};

use super::activity::{Activity, Load};
use super::instance::Instance;
use super::stream::Health;

#[cfg(test)]
pub use super::settle_policy::SettleName;
pub use super::settle_policy::{weight, Policy, SettleSetting};
#[cfg(test)]
use super::settle_policy::{DEFAULT_MAX, QUIET};

const LIVE_FIRST_WORK: Duration = Duration::from_millis(1_500);
const HEAVY_LIVE_FIRST_WORK: Duration = Duration::from_secs(5);
const LIVE_PERIOD: Duration = Duration::from_millis(250);
const LIVE_SUSTAINED: usize = 2;
const PROBE_PAUSE: Duration = Duration::from_millis(30);
const SHOWN_AFTER: Duration = Duration::from_millis(500);
const HUNG_GRACE: Duration = Duration::from_secs(10);
const PROBE_KEYS: [i16; 5] = [36, 48, 60, 72, 84];
const PROBE_HELD_FRAMES: usize = 5_760;
const PROBE_FRAMES: usize = 11_520;
const PROBE_BLOCK: usize = 256;
const FLUSH_MAX_FRAMES: usize = 96_000;
const STEADY_DB: f32 = 1.0;
const SOUNDING_PROBES: usize = 4;
const STEADY_RUN: usize = 3;
const SILENCE: f32 = 1.0e-4;
const PROBE_NOTE_ID: i32 = 0x7f00_0000;

#[derive(Clone, Copy, Debug)]
pub struct Settle {
    pub policy: Policy,
    pub pid: u32,
    pub realtime: bool,
}

// Realtime render mode: no probe chord, blocks no faster than real time; its samplers stream on threads relying on that pacing.
struct Probing {
    chord: bool,
    paced: bool,
    started: Instant,
    frames: u64,
}

impl Probing {
    fn new(chord: bool, paced: bool) -> Self {
        Self {
            chord,
            paced,
            started: Instant::now(),
            frames: 0,
        }
    }

    fn events(&self, start: usize) -> Vec<RingEvent> {
        if self.chord {
            probe_events(start)
        } else {
            Vec::new()
        }
    }

    fn wait(&mut self, frames: usize) {
        if !self.paced {
            return;
        }

        let due = self.started
            + Duration::from_secs_f64(
                self.frames as f64 / f64::from(nodaw_dsp::plan::INTERNAL_SAMPLE_RATE),
            );

        if let Some(ahead) = due.checked_duration_since(Instant::now()) {
            std::thread::sleep(ahead);
        }

        self.frames += frames as u64;
    }
}

enum Probe {
    Level(Option<f32>),
    Stopped,
    Hung,
}

#[derive(Default)]
struct Account {
    previous: Option<f32>,
    sounding: usize,
    steady_run: usize,
    idle_since: Option<Instant>,
    calm_since: Option<Instant>,
    quiet_since: Option<Instant>,
    passive: bool,
}

impl Account {
    fn settled(
        &mut self,
        level: Option<f32>,
        load: Option<Load>,
        progress: bool,
        policy: Policy,
    ) -> bool {
        let now = Instant::now();
        let measured = load.is_some();
        let hard = progress || load.is_some_and(|load| load.reads);
        let busy = hard || load.is_some_and(|load| load.cpu);
        let since = |at: &mut Option<Instant>, keep: bool| {
            if keep {
                now.duration_since(*at.get_or_insert(now))
            } else {
                *at = None;
                Duration::ZERO
            }
        };
        let idle_for = since(&mut self.idle_since, !busy);
        let calm_for = since(&mut self.calm_since, !hard);
        let window = if policy.sampler {
            policy.quiet
        } else {
            Duration::ZERO
        };
        let previous = std::mem::replace(&mut self.previous, level);

        let Some(level) = level else {
            self.sounding = 0;
            self.steady_run = 0;

            let resting = if self.passive { !hard } else { !busy };

            return since(&mut self.quiet_since, resting) >= policy.quiet;
        };

        self.quiet_since = None;
        self.sounding += 1;

        let steady = previous.is_some_and(|previous| (previous - level).abs() <= STEADY_DB);

        self.steady_run = if steady && !hard {
            self.steady_run + 1
        } else {
            0
        };

        let idle = !busy
            && idle_for >= window
            && (steady || (measured && self.sounding >= 2) || self.sounding >= SOUNDING_PROBES);
        let cpu_only = !hard
            && calm_for >= window
            && (self.steady_run >= STEADY_RUN || self.sounding >= 2 * SOUNDING_PROBES);

        idle || cpu_only
    }
}

pub fn offline(
    ring: &mut RingProducer,
    seq: &mut u32,
    position: u64,
    settle: Settle,
    health: &Health,
) -> Duration {
    let started = Instant::now();
    let hung_at = started + settle.policy.max + HUNG_GRACE;
    let mut activity = Activity::new(settle.pid);
    let mut probing = Probing::new(settle.policy.chord && !settle.realtime, settle.realtime);
    let mut account = Account {
        passive: !probing.chord,
        ..Account::default()
    };

    activity.busy(ring.stats().busy_ns);

    loop {
        let level = match probe(ring, seq, position, health, hung_at, &mut probing) {
            Probe::Level(level) => level,
            Probe::Stopped => break,
            Probe::Hung => {
                hung(health);

                return started.elapsed();
            }
        };
        if nodaw_dsp::offline::cancel_requested() {
            break;
        }

        let load = activity.busy(ring.stats().busy_ns);

        if account.settled(
            level,
            load,
            health.progress.load(Ordering::Acquire),
            settle.policy,
        ) {
            break;
        }

        if started.elapsed() >= SHOWN_AFTER {
            health.loading.store(true, Ordering::Release);
        }

        if started.elapsed() >= settle.policy.max {
            log::warn!(
                "a plugin was still loading after {} s; rendering anyway",
                settle.policy.max.as_secs()
            );
            break;
        }

        std::thread::sleep(PROBE_PAUSE);
    }

    if !nodaw_dsp::offline::cancel_requested()
        && !flush(ring, seq, position, health, hung_at, &mut probing)
    {
        hung(health);
    }

    ring.request_reset();
    health.loading.store(false, Ordering::Release);

    started.elapsed()
}

fn hung(health: &Health) {
    log::warn!("a plugin stopped answering while it settled");
    health.crashed.store(true, Ordering::Relaxed);
    health.loading.store(false, Ordering::Release);
}

fn probe(
    ring: &mut RingProducer,
    seq: &mut u32,
    position: u64,
    health: &Health,
    hung_at: Instant,
    probing: &mut Probing,
) -> Probe {
    let mut energy = 0.0f64;
    let mut peak = 0.0f32;

    for start in (0..PROBE_FRAMES).step_by(PROBE_BLOCK) {
        let events = probing.events(start);

        match block(
            ring,
            seq,
            position + start as u64,
            &events,
            health,
            hung_at,
            probing,
        ) {
            Block::Done {
                block_peak,
                block_energy,
            } => {
                peak = peak.max(block_peak);
                energy += block_energy;
            }
            Block::Stopped => return Probe::Stopped,
            Block::Hung => return Probe::Hung,
        }
    }

    Probe::Level((peak >= SILENCE).then(|| {
        let rms = (energy / (PROBE_FRAMES * 2) as f64).sqrt();

        (20.0 * rms.max(1e-12).log10()) as f32
    }))
}

fn probe_events(start: usize) -> Vec<RingEvent> {
    let ids = |key: i16| PROBE_NOTE_ID + i32::from(key);

    if start == 0 {
        PROBE_KEYS
            .iter()
            .map(|key| RingEvent::note_on(0, ids(*key), *key, 0.8))
            .collect()
    } else if (start..start + PROBE_BLOCK).contains(&PROBE_HELD_FRAMES) {
        let offset = (PROBE_HELD_FRAMES - start) as u32;

        PROBE_KEYS
            .iter()
            .map(|key| RingEvent::note_off(offset, ids(*key), *key))
            .collect()
    } else {
        Vec::new()
    }
}

fn flush(
    ring: &mut RingProducer,
    seq: &mut u32,
    position: u64,
    health: &Health,
    hung_at: Instant,
    probing: &mut Probing,
) -> bool {
    let off: Vec<RingEvent> = (0u8..16)
        .flat_map(|channel| {
            [123u8, 120].map(|controller| RingEvent::midi(0, [0xb0 | channel, controller, 0]))
        })
        .collect();

    for start in (0..FLUSH_MAX_FRAMES).step_by(PROBE_BLOCK) {
        let events: &[RingEvent] = if start == 0 { &off } else { &[] };

        match block(
            ring,
            seq,
            position + start as u64,
            events,
            health,
            hung_at,
            probing,
        ) {
            Block::Done { block_peak, .. } if block_peak < SILENCE => return true,
            Block::Done { .. } => {}
            Block::Stopped => return true,
            Block::Hung => return false,
        }
    }

    if probing.paced {
        log::warn!("a plugin still sounded after its notes ended; the render may start with it");
    }

    true
}

enum Block {
    Done { block_peak: f32, block_energy: f64 },
    Stopped,
    Hung,
}

fn block(
    ring: &mut RingProducer,
    seq: &mut u32,
    position: u64,
    events: &[RingEvent],
    health: &Health,
    hung_at: Instant,
    probing: &mut Probing,
) -> Block {
    let mut left = [0.0f32; PROBE_BLOCK];
    let mut right = [0.0f32; PROBE_BLOCK];
    let request = BlockRequest {
        seq: *seq,
        position,
        frames: PROBE_BLOCK,
        transport: Transport {
            tempo: 120.0,
            beats: 0.0,
            playing: 1,
            ..Transport::default()
        },
        events,
        input: None,
    };

    probing.wait(PROBE_BLOCK);

    if ring.publish(&request) != Published::Sent {
        return Block::Stopped;
    }

    loop {
        if ring.wait_collect(*seq, &mut left, &mut right, Some(Duration::from_millis(50))) {
            break;
        }

        if !health.alive.load(Ordering::Acquire) || nodaw_dsp::offline::cancel_requested() {
            return Block::Stopped;
        }

        if Instant::now() >= hung_at {
            return Block::Hung;
        }
    }

    *seq = seq.wrapping_add(1);

    let mut block_peak = 0.0f32;
    let mut block_energy = 0.0f64;

    for (l, r) in left.iter().zip(&right) {
        block_peak = block_peak.max(l.abs()).max(r.abs());
        block_energy += f64::from(l * l + r * r);
    }

    Block::Done {
        block_peak,
        block_energy,
    }
}

pub fn watch_live(instance: &Arc<Instance>, settle: Settle) {
    let weak: Weak<Instance> = Arc::downgrade(instance);
    let first_work = if settle.policy.heavy {
        HEAVY_LIVE_FIRST_WORK
    } else {
        LIVE_FIRST_WORK
    };

    instance.health.settling.store(true, Ordering::Release);

    let _ = std::thread::Builder::new()
        .name("nodaw-plugin-settle".into())
        .spawn(move || {
            let started = Instant::now();
            let mut activity = Activity::new(settle.pid);
            let mut run = 0;
            let mut seen = false;
            let mut quiet_since: Option<Instant> = None;

            loop {
                std::thread::sleep(LIVE_PERIOD);

                let Some(instance) = weak.upgrade() else {
                    return;
                };
                let health = &instance.health;

                if instance.crashed() {
                    finish(health, false);

                    return;
                }

                let load = activity.busy(instance.ring.stats().busy_ns);
                let busy = health.progress.load(Ordering::Acquire)
                    || load.is_some_and(|load| load.reads || (settle.policy.heavy && load.cpu));

                run = if busy { run + 1 } else { 0 };

                if run >= LIVE_SUSTAINED {
                    seen = true;
                    quiet_since = None;
                    health.loading.store(true, Ordering::Release);
                } else if seen && !busy {
                    if quiet_since.get_or_insert_with(Instant::now).elapsed() >= settle.policy.quiet
                    {
                        finish(health, true);

                        return;
                    }
                } else if !seen && started.elapsed() >= first_work {
                    finish(health, false);

                    return;
                }

                if started.elapsed() >= settle.policy.max {
                    log::warn!(
                        "plugin {} still loading after {} s",
                        instance.plugin_id,
                        settle.policy.max.as_secs()
                    );
                    finish(health, false);

                    return;
                }
            }
        });
}

fn finish(health: &Health, loaded: bool) {
    health.settling.store(false, Ordering::Release);
    health.loading.store(false, Ordering::Release);

    if health.started_while_settling.swap(false, Ordering::AcqRel) && loaded {
        health.ready.store(true, Ordering::Release);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_realtime_settle_plays_no_chord_and_no_faster_than_real_time() {
        let block = Duration::from_secs_f64(PROBE_BLOCK as f64 / 48_000.0);
        let mut realtime = Probing::new(false, true);
        let started = Instant::now();

        for _ in 0..20 {
            realtime.wait(PROBE_BLOCK);
        }

        assert!(started.elapsed() >= block * 19);
        assert!((0..PROBE_FRAMES)
            .step_by(PROBE_BLOCK)
            .all(|start| realtime.events(start).is_empty()));

        let mut offline = Probing::new(true, false);
        let started = Instant::now();

        for _ in 0..20 {
            offline.wait(PROBE_BLOCK);
        }

        assert!(started.elapsed() < block);
        assert_eq!(offline.events(0).len(), PROBE_KEYS.len());
    }

    #[test]
    fn a_probe_releases_every_note_it_starts() {
        let events: Vec<RingEvent> = (0..PROBE_FRAMES)
            .step_by(PROBE_BLOCK)
            .flat_map(|start| {
                probe_events(start)
                    .into_iter()
                    .map(move |event| (start, event))
            })
            .map(|(start, event)| RingEvent {
                offset: (start as u32) + event.offset,
                ..event
            })
            .collect();
        let count = |kind| events.iter().filter(|event| event.kind == kind).count();
        let ends: Vec<u32> = events
            .iter()
            .filter(|event| event.kind == nodaw_plugin_ipc::ring::EVENT_NOTE_OFF)
            .map(|event| event.offset)
            .collect();

        assert_eq!(
            count(nodaw_plugin_ipc::ring::EVENT_NOTE_ON),
            PROBE_KEYS.len()
        );
        assert_eq!(ends, vec![PROBE_HELD_FRAMES as u32; PROBE_KEYS.len()]);
    }

    const CPU: Option<Load> = Some(Load {
        cpu: true,
        reads: false,
    });
    const READS: Option<Load> = Some(Load {
        cpu: false,
        reads: true,
    });
    const IDLE: Option<Load> = Some(Load {
        cpu: false,
        reads: false,
    });

    fn policy(heavy: bool, quiet: Duration) -> Policy {
        Policy {
            max: DEFAULT_MAX,
            quiet,
            heavy,
            sampler: heavy,
            chord: true,
        }
    }

    #[test]
    fn a_steady_sound_settles_although_the_plugin_spends_cpu_all_the_time() {
        let plain = policy(false, QUIET);
        let mut account = Account::default();

        let settled: Vec<bool> = (0..5)
            .map(|_| account.settled(Some(-20.0), CPU, false, plain))
            .collect();

        assert_eq!(settled, [false, false, false, true, true]);

        let mut loading = Account::default();

        assert!((0..8).all(|_| !loading.settled(Some(-20.0), READS, false, plain)));
        assert!((0..8).all(|_| !loading.settled(Some(-20.0), IDLE, true, plain)));
        assert!(loading.settled(Some(-20.0), IDLE, false, plain));
    }

    #[test]
    fn a_heavy_sampler_stays_calm_for_its_quiet_window_even_while_it_sounds() {
        let heavy = policy(true, Duration::from_millis(150));
        let mut account = Account::default();

        assert!(!account.settled(Some(-20.0), IDLE, false, heavy));
        assert!(!account.settled(Some(-20.0), IDLE, false, heavy));
        assert!(!account.settled(Some(-20.0), READS, false, heavy));
        assert!(!account.settled(Some(-20.0), IDLE, false, heavy));

        std::thread::sleep(Duration::from_millis(200));

        assert!(account.settled(Some(-20.0), IDLE, false, heavy));
    }

    #[test]
    fn silence_settles_after_the_quiet_window_unless_the_plugin_works() {
        let plain = policy(false, Duration::from_millis(100));
        let mut account = Account::default();

        assert!(!account.settled(None, IDLE, false, plain));
        std::thread::sleep(Duration::from_millis(60));
        assert!(!account.settled(None, READS, false, plain));
        std::thread::sleep(Duration::from_millis(60));
        assert!(!account.settled(None, IDLE, false, plain));
        std::thread::sleep(Duration::from_millis(120));
        assert!(account.settled(None, IDLE, false, plain));
    }

    #[test]
    fn without_a_chord_only_reads_hold_a_silent_plugin() {
        let plain = policy(false, Duration::from_millis(100));
        let mut active = Account::default();
        let mut passive = Account {
            passive: true,
            ..Account::default()
        };

        for account in [&mut active, &mut passive] {
            assert!(!account.settled(None, CPU, false, plain));
        }

        std::thread::sleep(Duration::from_millis(120));

        assert!(!active.settled(None, CPU, false, plain));
        assert!(passive.settled(None, CPU, false, plain));
        assert!(!passive.settled(None, READS, false, plain));
    }
}
