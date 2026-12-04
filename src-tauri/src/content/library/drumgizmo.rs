use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use roxmltree::{Document, Node};

use super::drumgizmo_chokes::Chokes;
use super::drumgizmo_keys::{keys_of, midimap};
use super::import::{cancelled, CANCELLED_MESSAGE};
use super::library_path::resolve;
use super::text_encoding::decode;

const MAX_XML_BYTES: u64 = 4 * 1024 * 1024;
const MAX_INSTRUMENTS: usize = 64;
const MAX_HITS: usize = 64;
const MAX_LAYERS: usize = 8;
const MAX_GENERATED_BYTES: u64 = 4 * 1024 * 1024 * 1024;
const MAX_HIT_FRAMES: usize = 30 * 96_000;
const CLOSE_DB: f32 = 0.0;
const OVERHEAD_DB: f32 = -2.0;
const ROOM_DB: f32 = -6.0;
const AMP_VELTRACK: u8 = 30;

#[derive(Debug)]
pub struct ConvertedKit {
    pub sfz: String,
    pub notes: Vec<String>,
}

pub fn is_kit(path: &Path) -> bool {
    let Ok(file) = fs::File::open(path) else {
        return false;
    };
    let mut head = Vec::new();

    if file.take(64 * 1024).read_to_end(&mut head).is_err() {
        return false;
    }

    let (text, _) = decode(&head);

    root_element(&text) == Some("drumkit")
}

pub fn kit_in(folder: &Path) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = fs::read_dir(folder)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension.eq_ignore_ascii_case("xml"))
        })
        .collect();

    candidates.sort();
    candidates.into_iter().find(|path| is_kit(path))
}

pub fn convert(kit: &Path, out: &Path) -> Result<ConvertedKit, String> {
    let folder = kit.parent().ok_or("the kit has no folder")?;
    let text = read_xml(kit)?;
    let document =
        Document::parse(&text).map_err(|error| format!("the kit XML is not readable: {error}"))?;
    let root = document.root_element();
    let instruments = kit_instruments(root)?;
    let midimap = midimap(folder);
    let mut notes = vec![format!(
        "microphones mixed to stereo: close mics at {CLOSE_DB} dB, overheads at {OVERHEAD_DB} dB, room at {ROOM_DB} dB"
    )];
    let mut mixer = Mixer {
        out,
        written: 0,
        notes: &mut notes,
    };
    let mut parts: Vec<Part> = Vec::new();

    for (index, instrument) in instruments.iter().enumerate() {
        if cancelled() {
            return Err(CANCELLED_MESSAGE.into());
        }

        let keys = keys_of(&instrument.name, &midimap, index);
        let hits = match instrument_hits(folder, instrument) {
            Ok(hits) => hits,
            Err(error) => {
                mixer
                    .notes
                    .push(format!("{}: {error}; it was left out", instrument.name));
                continue;
            }
        };
        let slug = file_slug(&instrument.name, index);
        let mut files = Vec::new();

        for (hit_index, hit) in hits.iter().enumerate() {
            let file = format!("{slug}/{:02}.wav", hit_index + 1);

            mixer.mix(folder, instrument, hit, &file)?;
            files.push((hit.power, file));
        }

        if !files.is_empty() {
            parts.push(Part {
                name: instrument.name.clone(),
                group: index + 1,
                keys,
                files,
            });
        }
    }

    if parts.is_empty() {
        return Err("none of the kit's instruments has a readable hit".into());
    }

    let mut chokes = chokes(&instruments, &parts);

    if !chokes.off_by.is_empty() {
        notes.push(format!(
            "{} choke(s) kept: an instrument stops the ones it chokes",
            chokes.off_by.len()
        ));
    }

    notes.append(&mut chokes.notes);

    Ok(ConvertedKit {
        sfz: sfz(&parts, &chokes),
        notes,
    })
}

#[derive(Debug)]
struct KitInstrument {
    name: String,
    file: String,
    channels: BTreeMap<String, String>,
    chokes: Vec<String>,
}

#[derive(Debug)]
struct Hit {
    power: f64,
    audio: Vec<(String, String, usize)>,
}

struct Part {
    name: String,
    group: usize,
    keys: Vec<u8>,
    files: Vec<(f64, String)>,
}

fn kit_instruments(root: Node) -> Result<Vec<KitInstrument>, String> {
    if root.tag_name().name() != "drumkit" {
        return Err("the file is no DrumGizmo kit".into());
    }

    let list: Vec<KitInstrument> = root
        .descendants()
        .filter(|node| node.has_tag_name("instrument") && node.attribute("file").is_some())
        .take(MAX_INSTRUMENTS)
        .map(|node| KitInstrument {
            name: node.attribute("name").unwrap_or("Drum").trim().to_owned(),
            file: node.attribute("file").unwrap_or_default().to_owned(),
            channels: node
                .children()
                .filter(|child| child.has_tag_name("channelmap"))
                .filter_map(|child| {
                    Some((
                        child.attribute("in")?.to_owned(),
                        child.attribute("out")?.to_owned(),
                    ))
                })
                .collect(),
            chokes: node
                .descendants()
                .filter(|child| child.has_tag_name("choke"))
                .filter_map(|child| child.attribute("instrument").map(str::to_owned))
                .collect(),
        })
        .collect();

    if list.is_empty() {
        return Err("the kit lists no instruments".into());
    }

    Ok(list)
}

fn instrument_hits(folder: &Path, instrument: &KitInstrument) -> Result<Vec<Hit>, String> {
    let file = resolve("", &instrument.file)?;
    let text = read_xml(&safe_join(folder, &file)?)?;
    let document = Document::parse(&text)
        .map_err(|error| format!("`{}` is not readable: {error}", instrument.file))?;
    let base = parent_of(&file);
    let mut hits: Vec<Hit> = Vec::new();

    for node in document
        .descendants()
        .filter(|node| node.has_tag_name("sample"))
    {
        let mut audio = Vec::new();

        for child in node
            .children()
            .filter(|child| child.has_tag_name("audiofile"))
        {
            let Some(raw) = child.attribute("file") else {
                continue;
            };
            let channel = child.attribute("channel").unwrap_or_default().to_owned();
            let index = child
                .attribute("filechannel")
                .and_then(|index| index.parse().ok())
                .unwrap_or(1);

            audio.push((channel, resolve(&base, raw)?, index));
        }

        if !audio.is_empty() {
            let power = node
                .attribute("power")
                .and_then(|power| power.parse().ok())
                .filter(|power: &f64| power.is_finite())
                .unwrap_or(1.0);

            hits.push(Hit { power, audio });
        }
    }

    if hits.is_empty() {
        return Err("it has no hits".into());
    }

    hits.sort_by(|left, right| left.power.total_cmp(&right.power));

    if hits.len() > MAX_HITS {
        let step = hits.len() as f64 / MAX_HITS as f64;
        let picked: Vec<usize> = (0..MAX_HITS)
            .map(|index| (index as f64 * step) as usize)
            .collect();
        let mut index = 0;

        hits.retain(|_| {
            let keep = picked.contains(&index);

            index += 1;
            keep
        });
    }

    Ok(hits)
}

struct Mixer<'a> {
    out: &'a Path,
    written: u64,
    notes: &'a mut Vec<String>,
}

impl Mixer<'_> {
    fn mix(
        &mut self,
        folder: &Path,
        instrument: &KitInstrument,
        hit: &Hit,
        file: &str,
    ) -> Result<(), String> {
        let mut decoded: BTreeMap<String, (Vec<f32>, usize, u32)> = BTreeMap::new();
        let mut left: Vec<f32> = Vec::new();
        let mut right: Vec<f32> = Vec::new();
        let mut rate = 48_000;

        for (channel, audio, index) in &hit.audio {
            if !decoded.contains_key(audio) {
                decoded.insert(audio.clone(), read_wav(&safe_join(folder, audio)?)?);
            }

            let (samples, channels, sample_rate) = &decoded[audio];
            let Some(offset) = index.checked_sub(1).filter(|offset| offset < channels) else {
                continue;
            };
            let mic = instrument.channels.get(channel).unwrap_or(channel);
            let (gain_left, gain_right) = placement(mic);
            let frames = samples.len() / channels;

            rate = *sample_rate;
            left.resize(left.len().max(frames), 0.0);
            right.resize(right.len().max(frames), 0.0);

            for frame in 0..frames {
                let value = samples[frame * channels + offset];

                left[frame] += value * gain_left;
                right[frame] += value * gain_right;
            }
        }

        if left.is_empty() {
            return Err(format!(
                "{}: a hit has no readable recording",
                instrument.name
            ));
        }

        self.written += left.len() as u64 * 8;

        if self.written > MAX_GENERATED_BYTES {
            return Err("the kit's stereo mixdowns would be larger than 4 GiB".into());
        }

        let path = self.out.join(file);

        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }

        let spec = hound::WavSpec {
            channels: 2,
            sample_rate: rate,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        };
        let mut writer =
            hound::WavWriter::create(&path, spec).map_err(|error| error.to_string())?;

        for (left, right) in left.iter().zip(&right) {
            writer
                .write_sample(*left)
                .map_err(|error| error.to_string())?;
            writer
                .write_sample(*right)
                .map_err(|error| error.to_string())?;
        }

        writer.finalize().map_err(|error| error.to_string())?;

        Ok(())
    }
}

fn placement(name: &str) -> (f32, f32) {
    let lower = name.to_ascii_lowercase();
    let words: Vec<&str> = lower
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    let joined = words.concat();
    let db = if joined.starts_with("amb") || joined.contains("room") {
        ROOM_DB
    } else if joined.starts_with("oh") || joined.contains("overhead") {
        OVERHEAD_DB
    } else {
        CLOSE_DB
    };
    let gain = 10f32.powf(db / 20.0);
    let capital = name.trim_end().chars().last();
    let side = if joined.ends_with("left") || capital == Some('L') {
        -1.0
    } else if joined.ends_with("right") || capital == Some('R') {
        1.0
    } else {
        0.0
    };
    let angle = (side + 1.0) * std::f32::consts::FRAC_PI_4;

    (
        gain * angle.cos() * std::f32::consts::SQRT_2,
        gain * angle.sin() * std::f32::consts::SQRT_2,
    )
}

fn chokes(instruments: &[KitInstrument], parts: &[Part]) -> Chokes {
    let id_of = |name: &str| {
        parts
            .iter()
            .find(|part| part.name == name)
            .map(|part| part.group)
    };
    let mut stops: Vec<(usize, usize)> = instruments
        .iter()
        .filter_map(|instrument| Some((id_of(&instrument.name)?, &instrument.chokes)))
        .flat_map(|(by, choked)| {
            choked
                .iter()
                .filter_map(|name| id_of(name))
                .map(move |choked| (by, choked))
        })
        .collect();

    if stops.is_empty() {
        for open in parts.iter().filter(|part| part.keys.contains(&46)) {
            for closer in parts
                .iter()
                .filter(|part| part.keys.contains(&42) || part.keys.contains(&44))
            {
                stops.push((closer.group, open.group));
            }
        }
    }

    let ids: Vec<usize> = parts.iter().map(|part| part.group).collect();
    let names = parts
        .iter()
        .map(|part| (part.group, part.name.clone()))
        .collect();

    Chokes::of(&ids, &stops, &names)
}

fn sfz(parts: &[Part], chokes: &Chokes) -> String {
    let mut text =
        format!("<control>\n<global> group_label=Drum kit amp_veltrack={AMP_VELTRACK}\n");

    for part in parts {
        let label: String = part
            .name
            .chars()
            .filter(|c| !c.is_control() && *c != '=' && *c != '<')
            .collect();
        let off_by = chokes
            .off_by
            .get(&part.group)
            .map(|by| format!(" off_by={by}"))
            .unwrap_or_default();
        let group = chokes.group.get(&part.group).copied().unwrap_or(part.group);

        text.push_str(&format!(
            "<group> group_label={label} group={group}{off_by}\n"
        ));

        let layers = part.files.len().min(MAX_LAYERS);

        for layer in 0..layers {
            let from = layer * part.files.len() / layers;
            let to = (layer + 1) * part.files.len() / layers;
            let low_velocity = layer * 127 / layers + 1;
            let high_velocity = (layer + 1) * 127 / layers;
            let count = to - from;

            for (round, (_, file)) in part.files[from..to].iter().enumerate() {
                for key in &part.keys {
                    text.push_str(&format!(
                        "<region> key={key} lovel={low_velocity} hivel={high_velocity} lorand={:.4} hirand={:.4} sample={file}\n",
                        round as f64 / count as f64,
                        (round + 1) as f64 / count as f64
                    ));
                }
            }
        }
    }

    text
}

fn read_wav(path: &Path) -> Result<(Vec<f32>, usize, u32), String> {
    let mut reader =
        hound::WavReader::open(path).map_err(|error| format!("`{}`: {error}", path.display()))?;
    let spec = reader.spec();
    let channels = usize::from(spec.channels.max(1));
    let limit = MAX_HIT_FRAMES * channels;
    let samples: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Float => reader
            .samples::<f32>()
            .take(limit)
            .collect::<Result<_, _>>(),
        hound::SampleFormat::Int => {
            let scale = 1.0 / (1u64 << (spec.bits_per_sample.clamp(8, 32) - 1)) as f32;

            reader
                .samples::<i32>()
                .take(limit)
                .map(|sample| sample.map(|value| value as f32 * scale))
                .collect::<Result<_, _>>()
        }
    }
    .map_err(|error| format!("`{}`: {error}", path.display()))?;

    Ok((samples, channels, spec.sample_rate))
}

pub(super) fn read_xml(path: &Path) -> Result<String, String> {
    let metadata = fs::metadata(path).map_err(|_| format!("`{}` is missing", path.display()))?;

    if metadata.len() > MAX_XML_BYTES {
        return Err(format!("`{}` is too large", path.display()));
    }

    let bytes = fs::read(path).map_err(|error| error.to_string())?;

    Ok(decode(&bytes).0)
}

fn root_element(text: &str) -> Option<&str> {
    let mut rest = text;

    loop {
        let start = rest.find('<')?;

        rest = &rest[start + 1..];

        if rest.starts_with('?') || rest.starts_with('!') {
            continue;
        }

        let end = rest.find(|c: char| c.is_whitespace() || c == '>' || c == '/')?;

        return Some(&rest[..end]);
    }
}

fn safe_join(folder: &Path, relative: &str) -> Result<PathBuf, String> {
    let mut path = folder.to_path_buf();

    for part in relative.split('/') {
        match part {
            "" | "." => {}
            ".." => return Err(format!("`{relative}` leaves the kit folder")),
            part => path.push(part),
        }
    }

    Ok(path)
}

fn parent_of(file: &str) -> String {
    file.rsplit_once('/')
        .map(|(parent, _)| parent.to_owned())
        .unwrap_or_default()
}

fn file_slug(name: &str, index: usize) -> String {
    let slug: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>()
        .split('-')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-");

    if slug.is_empty() {
        format!("drum-{}", index + 1)
    } else {
        format!("{:02}-{slug}", index + 1)
    }
}

#[cfg(test)]
#[path = "drumgizmo_tests.rs"]
pub(super) mod tests;
