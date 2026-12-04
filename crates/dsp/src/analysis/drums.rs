use rustfft::num_complex::Complex32;
use rustfft::FftPlanner;

const N_FFT: usize = 1024;
const HOP_SECONDS: f64 = 0.01;
const BANDS: [(f32, f32); 5] = [
    (30.0, 120.0),
    (120.0, 400.0),
    (400.0, 2500.0),
    (2500.0, 6000.0),
    (6000.0, 16000.0),
];
const LOW: usize = 0;
const LOW_MID: usize = 1;
const MID: usize = 2;
const HIGH_MID: usize = 3;
const HIGH: usize = 4;
const PRESENT_DB: f32 = 12.0;
const KICK_OVER_MID_DB: f32 = 8.0;
const SNARE_LOWS_OVER_MID_DB: f32 = 4.0;
const WIRES_UNDER_MID_DB: f32 = -6.0;
const LOWS_BEFORE_FRAMES: usize = 2;
const LOWS_AFTER_FRAMES: usize = 6;
const SNARE_DECAY_DB: f32 = -6.0;
const SNARE_DECAY_FRAMES: usize = 25;
const SAME_HIT_SECONDS: f64 = 0.03;
const ATTACK_FRAMES: usize = 3;
const FLUX_FLOOR_DB: f32 = 3.0;
const MIN_RISE_DB: f32 = 6.0;
const PEAK_RADIUS: usize = 3;
const THRESHOLD_RADIUS: usize = 20;
const CLOSED_DECAY_DB: f32 = -12.0;
const OPEN_DECAY_DB: f32 = -15.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DrumHit {
    pub time: f64,
    pub lane: &'static str,
    pub velocity: u8,
}

pub fn detect(mono: &[f32], sample_rate: f32) -> Vec<DrumHit> {
    let hop = ((f64::from(sample_rate) * HOP_SECONDS).round() as usize).max(1);
    let bands = band_energies(mono, sample_rate, hop);

    if bands.len() < 2 * PEAK_RADIUS + 2 {
        return Vec::new();
    }

    let flux = band_flux(&bands);
    let levels: Vec<[f32; 5]> = bands.iter().map(|frame| frame.map(to_db)).collect();
    let reference: Vec<f32> = (0..BANDS.len())
        .map(|band| {
            percentile(
                &levels.iter().map(|frame| frame[band]).collect::<Vec<_>>(),
                0.98,
            )
        })
        .collect();
    let total: Vec<f32> = bands
        .iter()
        .map(|frame| to_db(frame.iter().sum()))
        .collect();
    let loudest = percentile(&total, 0.99);
    let latency = 0.25 * N_FFT as f64 / f64::from(sample_rate);
    let mut hits = Vec::new();

    for lane in LANES {
        for frame in peaks(&flux, lane.band) {
            let attack = Attack::at(&levels, &flux, &reference, frame);

            if !attack.sounds(lane.band, lane.rise_db, lane.within_db) || !(lane.accepts)(&attack) {
                continue;
            }

            let name = if lane.band == HIGH {
                attack.cymbal(&levels, frame, hop, sample_rate)
            } else {
                lane.name
            };
            let name = if lane.name == "t" { attack.tom() } else { name };
            let peak = (frame..(frame + ATTACK_FRAMES).min(total.len()))
                .map(|index| total[index])
                .fold(f32::NEG_INFINITY, f32::max);
            let velocity = (127.0 * libm::powf(10.0, (peak - loudest).min(0.0) / 40.0))
                .round()
                .clamp(1.0, 127.0) as u8;

            hits.push(DrumHit {
                time: frame as f64 * hop as f64 / f64::from(sample_rate) + latency,
                lane: name,
                velocity,
            });
        }
    }

    let drums: Vec<f64> = hits
        .iter()
        .filter(|hit| hit.lane == "k" || hit.lane == "s")
        .map(|hit| hit.time)
        .collect();

    hits.retain(|hit| {
        !hit.lane.starts_with('t')
            || drums
                .iter()
                .all(|time| (time - hit.time).abs() > SAME_HIT_SECONDS)
    });
    hits.sort_by(|left, right| left.time.total_cmp(&right.time));
    let mut kept: Vec<DrumHit> = Vec::with_capacity(hits.len());

    for hit in hits {
        if !kept
            .iter()
            .rev()
            .take_while(|other| hit.time - other.time <= SAME_HIT_SECONDS)
            .any(|other| other.lane == hit.lane)
        {
            kept.push(hit);
        }
    }

    kept
}

struct LaneRule {
    name: &'static str,
    band: usize,
    rise_db: f32,
    within_db: f32,
    accepts: fn(&Attack) -> bool,
}

const LANES: [LaneRule; 5] = [
    LaneRule {
        name: "k",
        band: LOW,
        rise_db: 9.0,
        within_db: 12.0,
        accepts: |attack| attack.over_mid(LOW) >= KICK_OVER_MID_DB,
    },
    LaneRule {
        name: "k",
        band: LOW_MID,
        rise_db: 15.0,
        within_db: 9.0,
        accepts: Attack::body_kick,
    },
    LaneRule {
        name: "s",
        band: MID,
        rise_db: 9.0,
        within_db: 30.0,
        accepts: |attack| {
            attack.mid_decay <= SNARE_DECAY_DB
                && !attack.kick_lows()
                && !attack.body_kick()
                && (attack.crack() || attack.noise_burst())
        },
    },
    LaneRule {
        name: "t",
        band: LOW_MID,
        rise_db: 9.0,
        within_db: 12.0,
        accepts: |attack| {
            attack.rise[LOW_MID] >= attack.rise[LOW] + 3.0
                && attack.rise[LOW_MID] >= attack.rise[MID] + 3.0
        },
    },
    LaneRule {
        name: "h",
        band: HIGH,
        rise_db: MIN_RISE_DB,
        within_db: 15.0,
        accepts: |_| true,
    },
];

fn peaks(flux: &[[f32; 5]], band: usize) -> Vec<usize> {
    let series: Vec<f32> = flux.iter().map(|frame| frame[band]).collect();

    (PEAK_RADIUS..series.len().saturating_sub(PEAK_RADIUS))
        .filter(|&frame| {
            let window = &series[frame - PEAK_RADIUS..=frame + PEAK_RADIUS];
            let local = median(
                &series[frame.saturating_sub(THRESHOLD_RADIUS)
                    ..(frame + THRESHOLD_RADIUS).min(series.len())],
            );

            series[frame] > 0.0
                && window.iter().all(|value| *value <= series[frame])
                && series[frame] > series[frame - 1]
                && series[frame] >= local + FLUX_FLOOR_DB
        })
        .collect()
}

struct Attack {
    rise: [f32; 5],
    level: [f32; 5],
    peak: [f32; 5],
    mid_decay: f32,
    low_rise_around: f32,
    low_peak_around: f32,
}

impl Attack {
    fn at(levels: &[[f32; 5]], flux: &[[f32; 5]], reference: &[f32], frame: usize) -> Self {
        let end = (frame + ATTACK_FRAMES).min(levels.len());
        let mut rise = [0.0f32; 5];
        let mut level = [0.0f32; 5];
        let mut peak = [f32::NEG_INFINITY; 5];

        for band in 0..BANDS.len() {
            rise[band] = (frame..end)
                .map(|index| flux[index][band])
                .fold(0.0, f32::max)
                + FLUX_FLOOR_DB;
            peak[band] = (frame..end)
                .map(|index| levels[index][band])
                .fold(f32::NEG_INFINITY, f32::max);
            level[band] = peak[band] - reference[band];
        }

        let later = (frame + SNARE_DECAY_FRAMES).min(levels.len() - 1);
        let around =
            frame.saturating_sub(LOWS_BEFORE_FRAMES)..(frame + LOWS_AFTER_FRAMES).min(levels.len());
        let low_rise_around = around
            .clone()
            .map(|index| flux[index][LOW])
            .fold(0.0, f32::max)
            + FLUX_FLOOR_DB;
        let low_peak_around = around
            .map(|index| levels[index][LOW])
            .fold(f32::NEG_INFINITY, f32::max);

        Self {
            rise,
            level,
            peak,
            mid_decay: levels[later][MID] - peak[MID],
            low_rise_around,
            low_peak_around,
        }
    }

    fn over_mid(&self, band: usize) -> f32 {
        self.peak[band] - self.peak[MID]
    }

    fn kick_lows(&self) -> bool {
        let with_hit =
            self.rise[LOW] >= MIN_RISE_DB + 3.0 && self.over_mid(LOW) > SNARE_LOWS_OVER_MID_DB;
        let after_click = self.low_rise_around >= MIN_RISE_DB + 3.0
            && self.low_peak_around - self.peak[MID] > SNARE_LOWS_OVER_MID_DB
            && self.over_mid(HIGH_MID) < WIRES_UNDER_MID_DB;

        with_hit || after_click
    }

    fn body_kick(&self) -> bool {
        self.rise[LOW_MID] >= 15.0
            && self.level[LOW_MID] >= -9.0
            && self.over_mid(LOW_MID) >= 5.0
            && self.over_mid(HIGH_MID) <= -15.0
    }

    fn crack(&self) -> bool {
        self.level[MID] >= -12.0
    }

    fn noise_burst(&self) -> bool {
        self.rise[HIGH_MID] >= 12.0
            && self.over_mid(HIGH_MID) >= 0.0
            && self.level[HIGH_MID] >= -6.0
            && self.level[HIGH_MID] >= self.level[HIGH] - 6.0
    }

    fn sounds(&self, band: usize, rise_db: f32, within_db: f32) -> bool {
        self.rise[band] >= rise_db && self.level[band] >= -within_db
    }

    fn cymbal(
        &self,
        levels: &[[f32; 5]],
        frame: usize,
        hop: usize,
        sample_rate: f32,
    ) -> &'static str {
        let decay = |seconds: f32| -> f32 {
            let later = frame + ((seconds * sample_rate / hop as f32).round() as usize).max(1);

            levels.get(later).map_or(-100.0, |values| values[HIGH]) - self.peak[HIGH]
        };

        if decay(0.12) <= CLOSED_DECAY_DB {
            "h"
        } else if self.sounds(MID, MIN_RISE_DB, PRESENT_DB)
            && self.sounds(HIGH_MID, MIN_RISE_DB, PRESENT_DB)
        {
            "c"
        } else if decay(0.4) <= OPEN_DECAY_DB {
            "o"
        } else {
            "r"
        }
    }

    fn tom(&self) -> &'static str {
        if self.peak[LOW] > self.peak[LOW_MID] {
            "t3"
        } else {
            "t1"
        }
    }
}

fn band_energies(mono: &[f32], sample_rate: f32, hop: usize) -> Vec<[f32; 5]> {
    let fft = FftPlanner::<f32>::new().plan_fft_forward(N_FFT);
    let window: Vec<f32> = (0..N_FFT)
        .map(|n| 0.5 - 0.5 * libm::cosf(2.0 * core::f32::consts::PI * n as f32 / N_FFT as f32))
        .collect();
    let bin_of = |hz: f32| ((hz * N_FFT as f32 / sample_rate).round() as usize).min(N_FFT / 2);
    let edges: Vec<(usize, usize)> = BANDS
        .iter()
        .map(|(low, high)| (bin_of(*low).max(1), bin_of(*high)))
        .collect();
    let frames = mono.len() / hop + 1;
    let mut buffer = vec![Complex32::new(0.0, 0.0); N_FFT];
    let mut out = Vec::with_capacity(frames);

    for frame in 0..frames {
        let start = (frame * hop) as isize - (N_FFT / 2) as isize;

        for (index, slot) in buffer.iter_mut().enumerate() {
            let position = start + index as isize;
            let sample = if position < 0 {
                0.0
            } else {
                mono.get(position as usize).copied().unwrap_or(0.0)
            };

            *slot = Complex32::new(sample * window[index], 0.0);
        }

        fft.process(&mut buffer);

        let mut energies = [0.0f32; 5];

        for (energy, (low, high)) in energies.iter_mut().zip(&edges) {
            *energy = buffer[*low..*high]
                .iter()
                .map(|value| value.norm_sqr())
                .sum();
        }

        out.push(energies);
    }

    out
}

fn band_flux(bands: &[[f32; 5]]) -> Vec<[f32; 5]> {
    let mut flux = vec![[0.0f32; 5]; bands.len()];

    for frame in 2..bands.len() {
        for band in 0..BANDS.len() {
            let now = to_db(bands[frame][band]);
            let before = to_db(bands[frame - 1][band]).max(to_db(bands[frame - 2][band]));

            flux[frame][band] = (now - before - FLUX_FLOOR_DB).max(0.0);
        }
    }

    flux
}

fn to_db(energy: f32) -> f32 {
    10.0 * libm::log10f(energy.max(1e-10))
}

fn percentile(values: &[f32], share: f32) -> f32 {
    if values.is_empty() {
        return 0.0;
    }

    let mut sorted = values.to_vec();

    sorted.sort_by(f32::total_cmp);

    sorted[((sorted.len() - 1) as f32 * share) as usize]
}

fn median(values: &[f32]) -> f32 {
    percentile(values, 0.5)
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 44_100.0;

    fn noise(seed: &mut u32) -> f32 {
        *seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);

        (*seed >> 8) as f32 / (1u32 << 23) as f32 - 1.0
    }

    fn kick(out: &mut [f32], at: usize) {
        for n in 0..(0.3 * RATE) as usize {
            let t = n as f32 / RATE;
            let frequency = 50.0 + 90.0 * libm::expf(-t * 40.0);

            if let Some(sample) = out.get_mut(at + n) {
                *sample += 0.9
                    * libm::sinf(2.0 * core::f32::consts::PI * frequency * t)
                    * libm::expf(-t * 12.0);
            }
        }
    }

    fn snare(out: &mut [f32], at: usize, seed: &mut u32) {
        let mut previous = 0.0;

        for n in 0..(0.2 * RATE) as usize {
            let t = n as f32 / RATE;
            let white = noise(seed);
            let bright = white - previous;

            previous = white;

            if let Some(sample) = out.get_mut(at + n) {
                *sample += (0.5 * bright
                    + 0.4 * libm::sinf(2.0 * core::f32::consts::PI * 190.0 * t)
                    + 0.3 * white)
                    * libm::expf(-t * 25.0);
            }
        }
    }

    fn hat(out: &mut [f32], at: usize, seed: &mut u32, decay: f32) {
        let mut previous = [0.0f32; 2];

        for n in 0..(0.6 * RATE) as usize {
            let white = noise(seed);
            let first = white - previous[0];
            let second = first - previous[1];

            previous = [white, first];

            if let Some(sample) = out.get_mut(at + n) {
                *sample += 0.3 * second * libm::expf(-(n as f32 / RATE) * decay);
            }
        }
    }

    #[test]
    fn a_rock_beat_finds_kicks_snares_and_hats() {
        let beat = (0.6 * RATE) as usize;
        let mut audio = vec![0.0f32; 16 * beat + RATE as usize];
        let mut seed = 7;

        for index in 0..16 {
            if index % 2 == 0 {
                kick(&mut audio, index * beat);
            } else {
                snare(&mut audio, index * beat, &mut seed);
            }

            hat(&mut audio, index * beat + beat / 2, &mut seed, 60.0);
        }

        let hits = detect(&audio, RATE);
        let count = |lane: &str| hits.iter().filter(|hit| hit.lane == lane).count();

        assert!(count("k") >= 7, "kicks {}", count("k"));
        assert!(count("s") >= 7, "snares {}", count("s"));
        assert!(count("h") >= 14, "hats {}", count("h"));
        assert!(hits
            .iter()
            .filter(|hit| hit.lane == "k")
            .all(|hit| ((hit.time / 1.2).round() * 1.2 - hit.time).abs() < 0.03));
    }

    fn body_kick(out: &mut [f32], at: usize) {
        for n in 0..(0.25 * RATE) as usize {
            let t = n as f32 / RATE;
            let frequency = 110.0 + 50.0 * libm::expf(-t * 30.0);
            let click = if n < 64 {
                0.4 * libm::sinf(2.0 * core::f32::consts::PI * 1_200.0 * t)
            } else {
                0.0
            };

            if let Some(sample) = out.get_mut(at + n) {
                *sample += 0.9
                    * libm::sinf(2.0 * core::f32::consts::PI * frequency * t)
                    * libm::expf(-t * 14.0)
                    + click;
            }
        }
    }

    #[test]
    fn a_kick_with_its_body_in_the_low_mids_is_a_kick_not_a_snare() {
        let beat = (0.6 * RATE) as usize;
        let mut audio = vec![0.0f32; 8 * beat + RATE as usize];

        for index in 0..8 {
            body_kick(&mut audio, index * beat);
        }

        let hits = detect(&audio, RATE);
        let count = |lane: &str| hits.iter().filter(|hit| hit.lane == lane).count();

        assert!(count("k") >= 7, "kicks {}", count("k"));
        assert_eq!(count("s"), 0, "snares {hits:?}");
    }

    #[test]
    fn a_long_ringing_cymbal_is_not_a_closed_hat() {
        let mut audio = vec![0.0f32; 3 * RATE as usize];
        let mut seed = 3;

        hat(&mut audio, RATE as usize / 2, &mut seed, 2.0);

        let lanes: Vec<&str> = detect(&audio, RATE).iter().map(|hit| hit.lane).collect();

        assert!(!lanes.is_empty() && !lanes.contains(&"h"), "{lanes:?}");
    }
}
