use std::path::Path;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::Duration;

use memmap2::Mmap;
use nodaw_dsp::traits::{Instrument, SplitEvent};

const RING_FRAMES: u64 = 48_000 * 4;
const AHEAD_FRAMES: u64 = 48_000 * 3;
const CHUNK_FRAMES: u64 = 48_000 / 4;
const PADS: usize = 4;
const PAD_FRAMES: u64 = 48_000 / 2;
const READER_PERIOD: Duration = Duration::from_millis(5);
const FRAME_BYTES: usize = 8;
const FRAME_BITS: u32 = 40;
const NO_PAD: u64 = u64::MAX;

pub struct MappedStem {
    map: Mmap,
    offset: usize,
    frames: u64,
    ring: Vec<AtomicU32>,
    read: AtomicU64,
    generation: AtomicU64,
    start: AtomicU64,
    end: AtomicU64,
    pads: Vec<Pad>,
    reader: Mutex<ReaderState>,
}

// Seqlock: `version` is odd while rewritten; read `version`, then `from`, copy, keep only if `version` is unchanged.
struct Pad {
    version: AtomicU64,
    from: AtomicU64,
    samples: Vec<AtomicU32>,
    used: AtomicU64,
}

struct ReaderState {
    generation: u64,
    start: u64,
    end: u64,
    uses: u64,
}

fn pack(generation: u64, frame: u64) -> u64 {
    (generation << FRAME_BITS) | frame
}

fn unpack(value: u64) -> (u64, u64) {
    (value >> FRAME_BITS, value & ((1 << FRAME_BITS) - 1))
}

fn silent(length: usize) -> Vec<AtomicU32> {
    (0..length).map(|_| AtomicU32::new(0)).collect()
}

impl MappedStem {
    pub fn open(file: &Path, watch: bool) -> Result<Arc<Self>, String> {
        let handle = std::fs::File::open(file)
            .map_err(|error| format!("cannot open the prepared track: {error}"))?;
        // SAFETY: the store writes a stem once under a temporary name and
        // renames it into place; a mapped file is never written again (a
        // re-render of the same key is a cache hit, pruning skips held stems).
        let map = unsafe { Mmap::map(&handle) }
            .map_err(|error| format!("cannot map the prepared track: {error}"))?;
        let (offset, bytes) = data_chunk(&map).ok_or("the prepared track is not a WAV file")?;
        let stem = Arc::new(Self {
            frames: (bytes / FRAME_BYTES) as u64,
            offset,
            map,
            ring: silent(RING_FRAMES as usize * 2),
            read: AtomicU64::new(0),
            generation: AtomicU64::new(0),
            start: AtomicU64::new(pack(0, 0)),
            end: AtomicU64::new(pack(0, 0)),
            pads: (0..PADS)
                .map(|_| Pad {
                    version: AtomicU64::new(0),
                    from: AtomicU64::new(NO_PAD),
                    samples: silent(PAD_FRAMES as usize * 2),
                    used: AtomicU64::new(0),
                })
                .collect(),
            reader: Mutex::new(ReaderState {
                generation: u64::MAX,
                start: 0,
                end: 0,
                uses: 0,
            }),
        });

        if watch {
            reader().watch(&stem);
        }

        Ok(stem)
    }

    fn mapped(&self, index: usize) -> f32 {
        let at = self.offset + index * 4;

        self.map
            .get(at..at + 4)
            .and_then(|bytes| bytes.try_into().ok())
            .map(f32::from_le_bytes)
            .unwrap_or(0.0)
    }

    fn locate(&self, frame: u64) {
        if !self.holds(frame, frame + 1) {
            self.generation.fetch_add(1, Ordering::AcqRel);
        }

        self.read.store(frame, Ordering::Release);
    }

    fn holds(&self, from: u64, to: u64) -> bool {
        let generation = self.generation.load(Ordering::Acquire);
        let (end_generation, end) = unpack(self.end.load(Ordering::Acquire));
        let (start_generation, start) = unpack(self.start.load(Ordering::Acquire));

        end_generation == generation && start_generation == generation && start <= from && to <= end
    }

    fn play(&self, frame: u64, out: &mut [f32], gain: f32) {
        let frames = (out.len() / 2) as u64;

        if self.holds(frame, frame + frames) {
            for (index, pair) in out.chunks_exact_mut(2).enumerate() {
                let slot = ((frame + index as u64) % RING_FRAMES) as usize * 2;

                pair[0] = f32::from_bits(self.ring[slot].load(Ordering::Relaxed)) * gain;
                pair[1] = f32::from_bits(self.ring[slot + 1].load(Ordering::Relaxed)) * gain;
            }

            return;
        }

        out.fill(0.0);

        for pad in &self.pads {
            if Self::copy_pad(pad, frame, out, gain) {
                return;
            }
        }
    }

    fn copy_pad(pad: &Pad, frame: u64, out: &mut [f32], gain: f32) -> bool {
        let frames = (out.len() / 2) as u64;
        let version = pad.version.load(Ordering::Acquire);
        let from = pad.from.load(Ordering::Acquire);
        let covers = version.is_multiple_of(2)
            && from != NO_PAD
            && from <= frame
            && frame + frames <= from + PAD_FRAMES;

        if !covers {
            return false;
        }

        let base = (frame - from) as usize * 2;

        for (index, pair) in out.chunks_exact_mut(2).enumerate() {
            let (left, right) = (
                pad.samples.get(base + index * 2),
                pad.samples.get(base + index * 2 + 1),
            );

            pair[0] = left.map_or(0.0, |sample| {
                f32::from_bits(sample.load(Ordering::Relaxed)) * gain
            });
            pair[1] = right.map_or(0.0, |sample| {
                f32::from_bits(sample.load(Ordering::Relaxed)) * gain
            });
        }

        std::sync::atomic::fence(Ordering::Acquire);

        if pad.version.load(Ordering::Relaxed) != version {
            out.fill(0.0);

            return false;
        }

        true
    }

    pub(super) fn feed(&self) {
        let mut reader = self.reader.lock().expect("stem reader");
        let generation = self.generation.load(Ordering::Acquire);
        let read = self.read.load(Ordering::Acquire).min(self.frames);

        if generation != reader.generation {
            reader.generation = generation;
            reader.start = read;
            reader.end = read;
            self.end.store(pack(generation, read), Ordering::Release);
            self.start.store(pack(generation, read), Ordering::Release);
            self.keep_pad(read, &mut reader);
        }

        let target = (read + AHEAD_FRAMES).min(self.frames);

        while reader.end < target {
            if self.generation.load(Ordering::Acquire) != generation {
                return;
            }

            let from = reader.end;
            let to = (from + CHUNK_FRAMES).min(target);

            reader.start = reader.start.max(to.saturating_sub(RING_FRAMES));
            self.start
                .store(pack(generation, reader.start), Ordering::Release);

            for frame in from..to {
                let slot = (frame % RING_FRAMES) as usize * 2;
                let index = frame as usize * 2;

                self.ring[slot].store(self.mapped(index).to_bits(), Ordering::Relaxed);
                self.ring[slot + 1].store(self.mapped(index + 1).to_bits(), Ordering::Relaxed);
            }

            reader.end = to;
            self.end.store(pack(generation, to), Ordering::Release);
        }
    }

    fn keep_pad(&self, frame: u64, reader: &mut ReaderState) {
        reader.uses += 1;

        if let Some(pad) = self.pads.iter().find(|pad| {
            let from = pad.from.load(Ordering::Acquire);

            from != NO_PAD && from <= frame && frame + PAD_FRAMES / 2 <= from + PAD_FRAMES
        }) {
            pad.used.store(reader.uses, Ordering::Relaxed);

            return;
        }

        let Some(pad) = self
            .pads
            .iter()
            .min_by_key(|pad| pad.used.load(Ordering::Relaxed))
        else {
            return;
        };

        pad.version.fetch_add(1, Ordering::AcqRel);
        pad.from.store(NO_PAD, Ordering::Release);
        std::sync::atomic::fence(Ordering::Release);

        for offset in 0..PAD_FRAMES.min(self.frames.saturating_sub(frame)) {
            let index = (frame + offset) as usize * 2;
            let slot = offset as usize * 2;

            pad.samples[slot].store(self.mapped(index).to_bits(), Ordering::Relaxed);
            pad.samples[slot + 1].store(self.mapped(index + 1).to_bits(), Ordering::Relaxed);
        }

        pad.used.store(reader.uses, Ordering::Relaxed);
        pad.from.store(frame, Ordering::Release);
        pad.version.fetch_add(1, Ordering::Release);
    }
}

fn data_chunk(bytes: &[u8]) -> Option<(usize, usize)> {
    if bytes.get(..4)? != b"RIFF" || bytes.get(8..12)? != b"WAVE" {
        return None;
    }

    let mut at = 12usize;

    while at + 8 <= bytes.len() {
        let id = &bytes[at..at + 4];
        let size = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().ok()?) as usize;
        let body = at + 8;

        if id == b"data" {
            return Some((body, size.min(bytes.len().saturating_sub(body))));
        }

        at = body.checked_add(size + size % 2)?;
    }

    None
}

struct Reader {
    stems: Mutex<Vec<Weak<MappedStem>>>,
}

fn reader() -> &'static Reader {
    static READER: OnceLock<Reader> = OnceLock::new();

    READER.get_or_init(|| {
        let _ = std::thread::Builder::new()
            .name("nodaw-stem-reader".into())
            .spawn(|| loop {
                std::thread::sleep(READER_PERIOD);

                let stems: Vec<Arc<MappedStem>> = {
                    let mut stems = reader().stems.lock().expect("reader stems");

                    stems.retain(|stem| stem.strong_count() > 0);
                    stems.iter().filter_map(Weak::upgrade).collect()
                };

                for stem in stems {
                    stem.feed();
                }
            });

        Reader {
            stems: Mutex::new(Vec::new()),
        }
    })
}

impl Reader {
    fn watch(&self, stem: &Arc<MappedStem>) {
        stem.feed();
        self.stems
            .lock()
            .expect("reader stems")
            .push(Arc::downgrade(stem));
    }
}

pub struct StreamedStem {
    stem: Arc<MappedStem>,
    gain: f32,
    position: u64,
    direct: bool,
    held: bool,
}

impl StreamedStem {
    pub fn new(stem: Arc<MappedStem>, gain_db: f32, direct: bool) -> Self {
        Self {
            stem,
            gain: nodaw_dsp::dsp::gain_from_db(gain_db),
            position: 0,
            direct,
            held: false,
        }
    }
}

impl Instrument for StreamedStem {
    fn render(&mut self, _events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        if self.held {
            out.fill(0.0);

            return;
        }

        let frames = (out.len() / 2) as u64;

        if self.direct {
            for (index, pair) in out.chunks_exact_mut(2).enumerate() {
                let frame = self.position + index as u64;
                let sample = frame as usize * 2;
                let inside = frame < self.stem.frames;

                pair[0] = if inside {
                    self.stem.mapped(sample) * self.gain
                } else {
                    0.0
                };
                pair[1] = if inside {
                    self.stem.mapped(sample + 1) * self.gain
                } else {
                    0.0
                };
            }
        } else {
            self.stem.play(self.position, out, self.gain);
            self.stem
                .read
                .store(self.position + frames, Ordering::Release);
        }

        self.position += frames;
    }

    fn reset(&mut self) {
        self.seek(0);
    }

    fn set_held(&mut self, held: bool) {
        self.held = held;
    }

    fn seek(&mut self, frame: u64) {
        self.position = frame;

        if !self.direct {
            self.stem.locate(frame);
        }
    }

    fn is_active(&self) -> bool {
        self.position < self.stem.frames
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stem() -> (tempfile::TempDir, Arc<MappedStem>) {
        let folder = tempfile::tempdir().expect("temp");
        let path = folder.path().join("ramp.wav");
        let spec = hound::WavSpec {
            channels: 2,
            sample_rate: 48_000,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        };
        let mut writer = hound::WavWriter::create(&path, spec).expect("wav");

        for frame in 0..48_000 * 10 {
            writer.write_sample(frame as f32).expect("left");
            writer.write_sample(-(frame as f32)).expect("right");
        }

        writer.finalize().expect("wav");

        let stem = MappedStem::open(&path, false).expect("map");

        (folder, stem)
    }

    fn block(player: &mut StreamedStem) -> Vec<f32> {
        let mut out = vec![0.0f32; 512];

        player.render(&[], &mut out, 48_000.0);
        out
    }

    #[test]
    fn the_audio_thread_plays_what_the_reader_put_in_the_ring_and_never_the_mapping() {
        let (_folder, stem) = stem();
        let mut player = StreamedStem::new(stem.clone(), 0.0, false);

        stem.feed();
        assert_eq!(block(&mut player)[..4], [0.0, -0.0, 1.0, -1.0]);

        player.seek(48_000 * 8);
        assert!(block(&mut player).iter().all(|sample| *sample == 0.0));

        stem.feed();
        assert_eq!(block(&mut player)[0], (48_000 * 8 + 256) as f32);

        player.seek(0);
        assert_eq!(block(&mut player)[2], 1.0);

        stem.feed();
        player.seek(256);
        assert_eq!(block(&mut player)[0], 256.0);
    }

    #[test]
    fn offline_players_read_the_mapping() {
        let (_folder, stem) = stem();
        let mut player = StreamedStem::new(stem, -6.0, true);

        player.seek(48_000 * 9);

        let out = block(&mut player);

        assert!((out[0] - 48_000.0 * 9.0 * nodaw_dsp::dsp::gain_from_db(-6.0)).abs() < 1.0);
    }

    #[test]
    fn a_pad_replaced_while_it_is_copied_gives_silence_or_the_right_audio() {
        let (_folder, stem) = stem();
        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let targets: Vec<u64> = (0..8).map(|index| index * 48_000).collect();
        let replacer = {
            let stem = stem.clone();
            let stop = stop.clone();
            let targets = targets.clone();

            std::thread::spawn(move || {
                let mut index = 0;

                while !stop.load(Ordering::Relaxed) {
                    let mut reader = stem.reader.lock().expect("reader");

                    stem.keep_pad(targets[index % targets.len()], &mut reader);
                    index += 1;
                }
            })
        };
        stem.generation.fetch_add(1, Ordering::AcqRel);

        let mut out = vec![0.0f32; 512];
        let (mut played, mut silent) = (0, 0);
        let started = std::time::Instant::now();

        while started.elapsed() < Duration::from_millis(1_500) {
            for target in &targets {
                let frame = target + 1_000;

                stem.play(frame, &mut out, 1.0);

                if out.iter().all(|sample| *sample == 0.0) {
                    silent += 1;
                    continue;
                }

                for (index, pair) in out.chunks_exact(2).enumerate() {
                    let expected = (frame + index as u64) as f32;

                    assert_eq!((pair[0], pair[1]), (expected, -expected), "frame {frame}");
                }

                played += 1;
            }
        }

        stop.store(true, Ordering::Relaxed);
        replacer.join().expect("replacer");
        assert!(played > 0 && silent > 0, "played {played}, silent {silent}");
    }
}
