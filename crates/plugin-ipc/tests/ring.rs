use std::path::PathBuf;
use std::time::Duration;

use nodaw_plugin_ipc::ring::{
    BlockRequest, Published, RingConsumer, RingEvent, RingProducer, Transport, SLOTS,
};

fn ring_path(name: &str) -> PathBuf {
    std::env::temp_dir().join(format!("nodaw-ring-test-{}-{name}", std::process::id()))
}

fn request<'a>(seq: u32, input: &'a [f32], events: &'a [RingEvent]) -> BlockRequest<'a> {
    BlockRequest {
        seq,
        position: u64::from(seq) * 64,
        frames: input.len(),
        transport: Transport::default(),
        events,
        input: Some((input, input)),
    }
}

#[test]
fn blocks_cross_threads_intact() {
    const BLOCKS: u32 = 20_000;

    let path = ring_path("stress");
    let mut producer = RingProducer::create(&path).expect("ring");
    let mut consumer = RingConsumer::open(&path).expect("open");
    let worker = std::thread::spawn(move || {
        let mut done = 0;

        while done < BLOCKS {
            let bell = consumer.doorbell();

            while let Some(mut block) = consumer.claim() {
                let mut view = block.view();
                let seq = view.seq as f32;
                let marker = view.events.first().map_or(0.0, |event| event.value as f32);
                let input = view.input;
                let [left, right] = &mut view.output;

                for (index, sample) in left.iter_mut().enumerate() {
                    *sample = input[0][index] + seq;
                }

                right.fill(marker);
                done += 1;
            }

            consumer.wait_for_work(bell, Some(Duration::from_millis(5)));
        }
    });
    let mut left = vec![0.0f32; 64];
    let mut right = vec![0.0f32; 64];

    for seq in 0..BLOCKS {
        let input: Vec<f32> = (0..64).map(|index| index as f32).collect();
        let events = [RingEvent::param(0, 1, f64::from(seq))];

        while producer.publish(&request(seq, &input, &events)) == Published::SlotBusy {
            std::thread::yield_now();
        }

        if seq > 8 {
            let earlier = seq - 8;

            assert!(
                producer.wait_collect(earlier, &mut left, &mut right, Some(Duration::from_secs(5))),
                "block {earlier}"
            );
            assert!(
                left.iter()
                    .enumerate()
                    .all(|(index, sample)| *sample == index as f32 + earlier as f32),
                "block {earlier} output"
            );
            assert!(
                right.iter().all(|sample| *sample == earlier as f32),
                "block {earlier} events"
            );
        }
    }

    for seq in BLOCKS - 8..BLOCKS {
        assert!(producer.wait_collect(seq, &mut left, &mut right, Some(Duration::from_secs(5))));
    }

    worker.join().expect("worker");
    let _ = std::fs::remove_file(path);
}

#[test]
fn a_claimed_slot_is_not_republished_and_a_dropped_claim_returns_it() {
    let path = ring_path("ownership");
    let mut producer = RingProducer::create(&path).expect("ring");
    let mut consumer = RingConsumer::open(&path).expect("open");
    let input = [0.25f32; 16];

    producer.request_reset();
    assert_eq!(producer.publish(&request(3, &input, &[])), Published::Sent);

    let mut block = consumer.claim().expect("claim");

    assert_eq!(
        block.view().reset_seq,
        1,
        "the reset before the block is visible with it"
    );
    assert_eq!(
        producer.publish(&request(3 + SLOTS as u32, &input, &[])),
        Published::SlotBusy,
        "the helper owns the slot"
    );

    let mut left = [0.0f32; 16];
    let mut right = [0.0f32; 16];

    assert!(!producer.collect(3, &mut left, &mut right), "not done yet");
    drop(block);
    assert!(
        producer.collect(3, &mut left, &mut right),
        "a dropped claim is a result"
    );
    assert!(consumer.claim().is_none());
    assert_eq!(producer.stats().processed, 1);
    let _ = std::fs::remove_file(path);
}
