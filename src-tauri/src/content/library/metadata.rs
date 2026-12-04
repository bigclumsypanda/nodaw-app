use std::collections::BTreeMap;

use crate::content::manifest::DrumMapEntry;

#[derive(Debug, Clone, PartialEq)]
pub struct Region {
    pub low: u8,
    pub high: u8,
    pub sample: String,
}

const ROLE_WORDS: [(&str, &[&str]); 7] = [
    (
        "drums",
        &[
            "drum",
            "drums",
            "drumkit",
            "drumkits",
            "kick",
            "snare",
            "hat",
            "hats",
            "hihat",
            "clap",
            "percussion",
            "perc",
            "tom",
            "toms",
            "cymbal",
            "cymbals",
            "kit",
            "cajon",
            "conga",
            "congas",
            "bongo",
            "bongos",
            "djembe",
            "tabla",
            "shaker",
            "tambourine",
            "taiko",
        ],
    ),
    (
        "bass",
        &[
            "bass",
            "basses",
            "sub",
            "808",
            "reese",
            "contrabass",
            "upright",
        ],
    ),
    ("arp", &["arp", "arps", "arpeggio", "sequence", "seq"]),
    (
        "pad",
        &[
            "pad",
            "pads",
            "atmosphere",
            "atmospheres",
            "ambient",
            "ambience",
            "soundscape",
            "drone",
            "drones",
            "texture",
            "textures",
            "choir",
            "choirs",
            "ensemble",
            "strings",
            "violins",
            "violas",
            "cellos",
            "horns",
            "trumpets",
            "trombones",
            "clarinets",
            "bassoons",
            "oboes",
            "swell",
            "swells",
        ],
    ),
    (
        "lead",
        &[
            "lead",
            "leads",
            "solo",
            "flute",
            "flutes",
            "violin",
            "viola",
            "cello",
            "sax",
            "saxophone",
            "trumpet",
            "clarinet",
            "oboe",
            "bassoon",
            "horn",
            "whistle",
            "recorder",
            "harmonica",
            "vocal",
            "erhu",
            "duduk",
        ],
    ),
    (
        "keys",
        &[
            "keys",
            "piano",
            "pianos",
            "organ",
            "organs",
            "epiano",
            "rhodes",
            "wurlitzer",
            "clav",
            "harpsichord",
            "celesta",
            "pluck",
            "plucks",
            "bell",
            "bells",
            "chimes",
            "mallet",
            "mallets",
            "marimba",
            "vibraphone",
            "glockenspiel",
            "xylophone",
            "kalimba",
            "harp",
            "guitar",
            "guitars",
            "ukulele",
            "banjo",
            "mandolin",
            "music",
            "musicbox",
            "toy",
        ],
    ),
    (
        "fx",
        &[
            "fx", "sfx", "effect", "effects", "riser", "impact", "noise", "sweep", "foley", "hit",
            "hits",
        ],
    ),
];

const LANE_WORDS: [(&str, &[&str]); 16] = [
    ("k", &["kick", "bd", "bassdrum", "kik"]),
    ("s:rim", &["rim", "rimshot", "sidestick", "stick"]),
    ("s", &["snare", "sd", "snr"]),
    ("o", &["open", "ohh", "oh"]),
    ("p", &["pedal", "foot", "phh"]),
    ("h", &["hat", "hihat", "hh", "chh", "closed"]),
    ("r", &["ride"]),
    ("c", &["crash"]),
    ("ch", &["china"]),
    ("sp", &["splash"]),
    ("t4", &["tom4", "ftom2"]),
    ("t3", &["tom3", "lowtom", "floor", "ftom1", "ftom"]),
    ("t1", &["tom1", "hitom", "high"]),
    ("t2", &["tom2", "midtom"]),
    ("cl", &["clap", "claps"]),
    ("sh", &["shaker", "shake"]),
];
const GM_LANES: [(&str, u8); 22] = [
    ("k", 36),
    ("s", 38),
    ("s:rim", 40),
    ("s:side", 37),
    ("h", 42),
    ("hh", 46),
    ("o", 46),
    ("p", 44),
    ("r", 51),
    ("rb", 53),
    ("c", 49),
    ("c2", 57),
    ("sp", 55),
    ("ch", 52),
    ("t1", 50),
    ("t2", 47),
    ("t3", 45),
    ("t4", 41),
    ("cl", 39),
    ("cb", 56),
    ("sh", 70),
    ("tb", 54),
];

pub fn tokens(words: &[String]) -> Vec<String> {
    words
        .iter()
        .flat_map(|word| {
            word.to_lowercase()
                .split(|c: char| !c.is_alphanumeric())
                .filter(|token| !token.is_empty())
                .map(str::to_owned)
                .collect::<Vec<_>>()
        })
        .collect()
}

pub fn role(words: &[String]) -> &'static str {
    let named = |words: &[String]| {
        let tokens = tokens(words);

        ROLE_WORDS
            .iter()
            .find(|(_, list)| tokens.iter().any(|token| list.contains(&token.as_str())))
            .map(|(role, _)| *role)
    };

    words
        .first()
        .and_then(|name| named(std::slice::from_ref(name)))
        .or_else(|| named(words))
        .unwrap_or("keys")
}

pub fn tags(words: &[String]) -> Vec<String> {
    let mut tags = vec!["user".to_owned()];

    for token in tokens(words) {
        if tags.len() >= 15 {
            break;
        }

        if token.len() >= 3
            && token.len() <= 24
            && !token.chars().all(|c| c.is_ascii_digit())
            && !tags.contains(&token)
        {
            tags.push(token);
        }
    }

    tags
}

pub fn regions(sfz: &str) -> Vec<Region> {
    let mut inherited: BTreeMap<&'static str, (u8, u8)> = BTreeMap::new();
    let mut regions = Vec::new();
    let mut offset = KeyOffset::default();

    for line in sfz.lines() {
        let Some(rest) = line.strip_prefix('<') else {
            continue;
        };
        let Some((header, opcodes)) = rest.split_once('>') else {
            continue;
        };
        let (opcodes, sample) = match opcodes.split_once(" sample=") {
            Some((opcodes, sample)) => (opcodes, Some(sample.trim())),
            None => (opcodes, None),
        };
        let range = key_range(opcodes);

        match header {
            "control" => offset.read(opcodes),
            "global" | "master" | "group" => {
                let level = match header {
                    "global" => "global",
                    "master" => "master",
                    _ => "group",
                };

                if level != "group" {
                    inherited.remove("group");
                }

                if level == "global" {
                    inherited.remove("master");
                }

                match range {
                    Some(range) => inherited.insert(level, range),
                    None => inherited.remove(level),
                };
            }
            "region" => {
                let fallback = ["group", "master", "global"]
                    .iter()
                    .find_map(|level| inherited.get(level).copied())
                    .unwrap_or((0, 127));
                let (low, high) = offset.shift(range.unwrap_or(fallback));

                if let Some(sample) = sample.filter(|sample| !sample.starts_with('*')) {
                    regions.push(Region {
                        low,
                        high,
                        sample: sample.to_owned(),
                    });
                }
            }
            _ => {}
        }
    }

    regions
}

#[derive(Default)]
pub struct KeyOffset {
    notes: i32,
    octaves: i32,
}

impl KeyOffset {
    pub fn read(&mut self, opcodes: &str) {
        for pair in opcodes.split_whitespace() {
            let Some((name, value)) = pair.split_once('=') else {
                continue;
            };
            let Ok(value) = value.parse::<i32>() else {
                continue;
            };

            match name.to_ascii_lowercase().as_str() {
                "note_offset" => self.notes = value.clamp(-127, 127),
                "octave_offset" => self.octaves = value.clamp(-10, 10),
                _ => {}
            }
        }
    }

    pub fn semitones(&self) -> i32 {
        self.notes + 12 * self.octaves
    }

    pub fn shift(&self, (low, high): (u8, u8)) -> (u8, u8) {
        if (low, high) == (0, 127) {
            return (low, high);
        }

        let moved = |key: u8| (i32::from(key) + self.semitones()).clamp(0, 127) as u8;

        (moved(low), moved(high))
    }
}

pub fn playable_range(regions: &[Region]) -> Option<[u8; 2]> {
    let low = regions.iter().map(|region| region.low).min()?;
    let high = regions.iter().map(|region| region.high).max()?;

    (high > low && !(low == 0 && high == 127)).then_some([low, high])
}

pub fn drum_map(regions: &[Region]) -> Option<BTreeMap<String, DrumMapEntry>> {
    let mut map: BTreeMap<String, Vec<u8>> = BTreeMap::new();

    for region in regions
        .iter()
        .filter(|region| region.high.saturating_sub(region.low) <= 2)
    {
        let path = region.sample.to_lowercase();
        let mut parts = path.rsplit('/');
        let lane_of = |part: &str, inside: bool| {
            let words: Vec<&str> = part
                .split(|c: char| !c.is_ascii_alphanumeric())
                .filter(|word| !word.is_empty())
                .collect();

            LANE_WORDS
                .iter()
                .find(|(_, list)| {
                    words.iter().any(|word| {
                        list.contains(word)
                            || list.iter().any(|item| {
                                item.len() > 3
                                    && (word.starts_with(item) || (inside && word.contains(item)))
                            })
                    })
                })
                .map(|(lane, _)| *lane)
        };
        let lane = parts
            .next()
            .and_then(|file| lane_of(file, false))
            .or_else(|| parts.next().and_then(|folder| lane_of(folder, true)));

        if let Some(lane) = lane {
            let notes = map.entry(lane.to_owned()).or_default();

            if !notes.contains(&region.low) && notes.len() < 8 {
                notes.push(region.low);
            }
        }
    }

    let has = |note: u8| {
        regions
            .iter()
            .any(|region| region.low <= note && note <= region.high)
    };

    for (lane, note) in GM_LANES {
        if !map.contains_key(lane) && has(note) {
            map.insert(lane.to_owned(), vec![note]);
        }
    }

    (!map.is_empty()).then(|| {
        map.into_iter()
            .take(48)
            .map(|(lane, notes)| (lane, DrumMapEntry { notes, cc: None }))
            .collect()
    })
}

pub fn region_keys(sfz: &str) -> Vec<u8> {
    let keys: Vec<u8> = sfz
        .split('<')
        .skip(1)
        .filter(|header| header.starts_with("region>") || header.starts_with("group>"))
        .filter_map(|header| key_range(header.split_once('>').map_or("", |(_, opcodes)| opcodes)))
        .map(|(low, _)| low)
        .collect::<std::collections::BTreeSet<u8>>()
        .into_iter()
        .collect();
    let step = keys.len().div_ceil(16).max(1);

    keys.into_iter().step_by(step).collect()
}

fn key_range(opcodes: &str) -> Option<(u8, u8)> {
    let mut low = None;
    let mut high = None;

    for pair in opcodes.split_whitespace() {
        let Some((name, value)) = pair.split_once('=') else {
            continue;
        };
        let note = super::sfz_text::sfz_key(value);

        match name.to_ascii_lowercase().as_str() {
            "key" => {
                low = note;
                high = note;
            }
            "lokey" => low = note,
            "hikey" => high = note,
            _ => {}
        }
    }

    match (low, high) {
        (None, None) => None,
        (low, high) => Some((low.unwrap_or(0), high.unwrap_or(127))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(list: &[&str]) -> Vec<String> {
        list.iter().map(|word| (*word).to_owned()).collect()
    }

    #[test]
    fn roles_tags_ranges_and_kits_come_from_the_library() {
        assert_eq!(role(&words(&["Felt Piano", "Pianobook"])), "keys");
        assert_eq!(role(&words(&["My Kits/Garage Kit"])), "drums");
        assert_eq!(role(&words(&["Solo Cello Legato"])), "lead");
        assert_eq!(role(&words(&["Something"])), "keys");
        assert_eq!(role(&words(&["jRhodes3d-mono"])), "keys");
        assert_eq!(role(&words(&["Emily Five Voice"])), "keys");
        assert_eq!(role(&words(&["1st Violins Sustain"])), "pad");
        assert_eq!(role(&words(&["Glockenspiel", "Percussion"])), "keys");
        assert_eq!(role(&words(&["Close Room", "Naked Drums"])), "drums");
        assert_eq!(role(&words(&["ALL", "Salamander Drumkit"])), "drums");
        assert_eq!(
            region_keys(
                "<group> lokey=55 hikey=56
<region> key=57 sample=a.wav
<region> key=c4 sample=b.wav
"
            ),
            vec![55, 57, 60]
        );
        assert_eq!(
            tags(&words(&["Felt Piano", "soft", "Felt"])),
            vec!["user", "felt", "piano", "soft"]
        );

        let sfz = "<group> lokey=40 hikey=80\n<region> pitch_keycenter=60 sample=a.wav\n<region> key=36 sample=Kit/Kick 01.wav\n<region> key=38 sample=Kit/snare_top.wav\n<region> key=42 sample=Kit/x.wav\n";
        let found = regions(sfz);

        assert_eq!(
            found[0],
            Region {
                low: 40,
                high: 80,
                sample: "a.wav".into()
            }
        );
        assert_eq!(playable_range(&found), Some([36, 80]));

        let map = drum_map(&found).unwrap();

        assert_eq!(map["k"].notes, vec![36]);
        assert_eq!(map["s"].notes, vec![38]);
        assert_eq!(map["h"].notes, vec![42]);

        let kit = "<region> key=48 sample=06-tom1/01.wav
<region> key=47 sample=07-tom2/01.wav
<region> key=43 sample=08-ftom1/01.wav
<region> key=41 sample=09-ftom2/01.wav
<region> key=42 sample=10-hihatclosed/01.wav
<region> key=46 sample=11-hihatopen/01.wav
<region> key=44 sample=12-hihatpedal/01.wav
";
        let toms = drum_map(&regions(kit)).unwrap();

        assert_eq!(
            ["t1", "t2", "t3", "t4", "h", "o", "p"].map(|lane| toms[lane].notes.clone()),
            [
                vec![48],
                vec![47],
                vec![43],
                vec![41],
                vec![42],
                vec![46],
                vec![44]
            ]
        );
    }

    #[test]
    fn key_offsets_move_bounded_ranges_and_leave_the_whole_keyboard() {
        let range = |sfz: &str| playable_range(&regions(sfz));

        assert_eq!(
            range("<control> note_offset=12\n<region> lokey=40 hikey=60 sample=a.wav\n"),
            Some([52, 72])
        );
        assert_eq!(
            range("<control> octave_offset=-1\n<region> lokey=40 hikey=60 sample=a.wav\n"),
            Some([28, 48])
        );
        assert_eq!(
            range("<control> note_offset=12\n<region> pitch_keycenter=60 sample=a.wav\n"),
            None
        );
        assert_eq!(
            range("<control> note_offset=12\n<region> lokey=0 hikey=127 sample=a.wav\n"),
            None
        );
    }
}
