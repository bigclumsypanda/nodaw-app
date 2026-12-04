use std::collections::BTreeSet;

#[derive(Debug, Default)]
pub struct ConvertedInstrument {
    pub name: String,
    pub sfz: String,
    pub layers: Vec<ConvertedLayer>,
    pub default_articulation: Option<String>,
    pub words: Vec<String>,
    pub samples: BTreeSet<String>,
    pub notes: Vec<String>,
}

#[derive(Debug)]
pub struct ConvertedLayer {
    pub name: String,
    pub sfz: String,
}

const ARTICULATION_WORDS: &[(&str, &[&str])] = &[
    ("staccatissimo", &["staccatissimo"]),
    (
        "staccato",
        &["staccato", "stacc", "stac", "short", "shorts"],
    ),
    ("spiccato", &["spiccato", "spicc", "spic"]),
    ("bartok-pizzicato", &["bartok", "snap"]),
    ("pizzicato", &["pizzicato", "pizz", "pizz.", "plucked"]),
    ("legato", &["legato", "leg", "slur", "slurred"]),
    ("tremolo", &["tremolo", "trem", "tremolando"]),
    ("trill", &["trill", "trills"]),
    ("harmonic", &["harmonic", "harmonics", "harm", "flageolet"]),
    ("palm-mute", &["palm", "palmmute", "palm-mute", "pm"]),
    (
        "con-sordino",
        &["sordino", "sord", "con-sordino", "consord"],
    ),
    ("mute", &["mute", "muted", "damped", "damp"]),
    ("col-legno", &["legno", "col-legno"]),
    ("sul-ponticello", &["ponticello", "pont", "sul-ponticello"]),
    ("sul-tasto", &["tasto", "sul-tasto"]),
    ("flautando", &["flautando", "flaut"]),
    ("vibrato", &["vibrato", "vib"]),
    ("marcato", &["marcato", "marc"]),
    ("sforzando", &["sforzando", "sforz", "sfz"]),
    ("accent", &["accent", "accented"]),
    ("tenuto", &["tenuto", "ten"]),
    ("portato", &["portato"]),
    ("arco", &["arco"]),
    (
        "sustain",
        &[
            "sustain",
            "sustains",
            "sus",
            "long",
            "longs",
            "normal",
            "ordinario",
            "ord",
            "natural",
        ],
    ),
    ("slide", &["slide", "slides", "gliss"]),
    ("hammer-on", &["hammer", "hammer-on", "hammeron"]),
    ("ghost", &["ghost"]),
    ("flutter", &["flutter", "flz", "fluttertongue"]),
    ("growl", &["growl"]),
    ("dead-note", &["dead", "deadnote", "dead-note"]),
];

pub fn articulation_of(words: &[String]) -> Option<&'static str> {
    let lowered: Vec<String> = words
        .iter()
        .flat_map(|word| {
            word.to_lowercase()
                .split(|c: char| !c.is_alphanumeric() && c != '-')
                .filter(|part| !part.is_empty())
                .map(str::to_owned)
                .collect::<Vec<_>>()
        })
        .collect();

    ARTICULATION_WORDS
        .iter()
        .find(|(_, synonyms)| lowered.iter().any(|word| synonyms.contains(&word.as_str())))
        .map(|(name, _)| *name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn library_words_name_articulations() {
        let words = |list: &[&str]| {
            list.iter()
                .map(|word| (*word).to_owned())
                .collect::<Vec<_>>()
        };

        assert_eq!(
            articulation_of(&words(&["Violins Pizz"])),
            Some("pizzicato")
        );
        assert_eq!(articulation_of(&words(&["Long notes"])), Some("sustain"));
        assert_eq!(articulation_of(&words(&["Close mic"])), None);
    }
}
