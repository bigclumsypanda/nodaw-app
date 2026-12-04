use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use serde_json::json;

use super::InstrumentPool;
use crate::plan::{Articulation, InstrumentPlan};
use crate::traits::{Instrument, InstrumentFactory, SplitEvent, SplitEventKind};

#[derive(Default)]
struct Log {
    events: Vec<SplitEventKind>,
    resets: usize,
}

struct Voice {
    log: Arc<Mutex<Log>>,
    blocks: f32,
}

impl Instrument for Voice {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        self.blocks += 1.0;
        out.fill(self.blocks);
        self.log
            .lock()
            .unwrap()
            .events
            .extend(events.iter().map(|event| event.kind));
    }

    fn handle_event(&mut self, event: SplitEventKind) {
        self.log.lock().unwrap().events.push(event);
    }

    fn reset(&mut self) {
        self.log.lock().unwrap().resets += 1;
    }
}

#[derive(Default)]
struct CountingFactory {
    created: AtomicUsize,
    log: Arc<Mutex<Log>>,
}

impl InstrumentFactory for CountingFactory {
    fn create(&self, _plan: &InstrumentPlan, _rate: f32) -> Result<Box<dyn Instrument>, String> {
        self.created.fetch_add(1, Ordering::Relaxed);

        Ok(Box::new(Voice {
            log: Arc::clone(&self.log),
            blocks: 0.0,
        }))
    }
}

fn sampled(path: &str) -> InstrumentPlan {
    InstrumentPlan {
        kind: crate::sampler::SFIZZ.into(),
        gain_db: 0.0,
        params: json!({ "path": path }),
    }
}

fn note_on(id: u64, pitch: u8) -> SplitEventKind {
    SplitEventKind::NoteOn {
        id,
        pitch,
        velocity: 100,
        articulation: Articulation::Normal,
        glide: false,
    }
}

#[test]
fn an_unchanged_sampled_instrument_is_loaded_once_across_prepare_passes() {
    let pool = Arc::new(InstrumentPool::new());
    let inner = Arc::new(CountingFactory::default());
    let first = pool.factory(inner.clone());
    let kit = sampled("drums/kit.sfz");
    let graph_a: Vec<_> = (0..2)
        .map(|_| first.create(&kit, 48_000.0).unwrap())
        .collect();

    assert_eq!(inner.created.load(Ordering::Relaxed), 2);

    let second = pool.factory(inner.clone());
    let graph_b: Vec<_> = (0..2)
        .map(|_| second.create(&kit, 48_000.0).unwrap())
        .chain(std::iter::once(
            second.create(&sampled("bass.sfz"), 48_000.0).unwrap(),
        ))
        .collect();

    assert_eq!(inner.created.load(Ordering::Relaxed), 3);

    drop(graph_a);
    drop(graph_b);

    assert_eq!(pool.live(), 0);
}

#[test]
fn a_handover_keeps_voices_confirms_chased_notes_and_mirrors_the_fading_graph() {
    let pool = Arc::new(InstrumentPool::new());
    let inner = Arc::new(CountingFactory::default());
    let plan = sampled("keys.sfz");
    let mut old = pool.factory(inner.clone()).create(&plan, 48_000.0).unwrap();
    let mut out = vec![0.0; 64];

    old.seek(0);
    old.render(
        &[
            SplitEvent {
                frame: 0,
                kind: note_on(1, 60),
            },
            SplitEvent {
                frame: 0,
                kind: note_on(2, 64),
            },
        ],
        &mut out,
        48_000.0,
    );

    let mut new = pool.factory(inner.clone()).create(&plan, 48_000.0).unwrap();

    new.seek(4_800);
    new.handle_event(note_on(1, 60));
    new.render(&[], &mut out, 48_000.0);

    let mut faded = vec![0.0; 64];

    old.render(&[], &mut faded, 48_000.0);

    let log = inner.log.lock().unwrap();

    assert_eq!(inner.created.load(Ordering::Relaxed), 1);
    assert_eq!(log.resets, 1, "only the first graph's own seek resets");
    assert_eq!(
        &log.events[2..],
        &[SplitEventKind::NoteOff { id: 2, pitch: 64 }],
        "the chased note is not started again; the dropped one is released"
    );
    assert_eq!(out, faded, "the fading graph plays the owner's block");
    assert!(out.iter().all(|&sample| sample == 2.0));
}
