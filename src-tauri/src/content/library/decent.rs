use std::collections::{BTreeMap, BTreeSet};

use roxmltree::{Document, Node};

use super::converted::{articulation_of, ConvertedInstrument, ConvertedLayer};
use super::library_path::{folder_of, resolve};
use super::sfz_text::{format_number, gain_db, midi_note, SfzLine};

const MAX_LAYERS: usize = 16;
pub const MAX_PRESET_BYTES: usize = 4 * 1024 * 1024;

pub fn convert(preset: &str, text: &str) -> Result<ConvertedInstrument, String> {
    if text.len() > MAX_PRESET_BYTES {
        return Err("the preset is larger than 4 MiB".into());
    }

    let document =
        Document::parse(text).map_err(|error| format!("not a Decent Sampler preset: {error}"))?;
    let root = document.root_element();

    if !root.has_tag_name("DecentSampler") {
        return Err("not a Decent Sampler preset (no <DecentSampler> element)".into());
    }

    let groups = child(root, "groups").ok_or("the preset has no <groups>")?;
    let group_nodes: Vec<Node> = groups
        .children()
        .filter(|node| node.has_tag_name("group"))
        .collect();
    let base = folder_of(preset);
    let mut converter = Converter {
        base,
        groups,
        tags: tag_ids(&group_nodes),
        instrument: ConvertedInstrument {
            name: preset_name(preset),
            ..Default::default()
        },
    };
    let states = KeyswitchStates::read(root, &group_nodes);
    let default = states.playing(&states.initial, &group_nodes);

    converter.instrument.sfz = converter.sfz(&group_nodes, &default);

    for (name, playing) in states.layers(&group_nodes, &default) {
        let sfz = converter.sfz(&group_nodes, &playing);

        if playing == default {
            converter.instrument.default_articulation = Some(name.clone());
        }

        converter
            .instrument
            .layers
            .push(ConvertedLayer { name, sfz });
    }

    converter.note_unconverted(root);
    converter
        .instrument
        .words
        .extend(group_nodes.iter().flat_map(|group| words(*group)));

    if converter.instrument.samples.is_empty() {
        return Err("the preset plays no samples".into());
    }

    Ok(converter.instrument)
}

struct Converter<'a, 'input> {
    base: &'a str,
    groups: Node<'a, 'input>,
    tags: BTreeMap<String, usize>,
    instrument: ConvertedInstrument,
}

impl Converter<'_, '_> {
    fn sfz(&mut self, group_nodes: &[Node], playing: &BTreeSet<usize>) -> String {
        let mut out = String::new();

        for (index, group) in group_nodes.iter().enumerate() {
            if !playing.contains(&index) {
                continue;
            }

            let mut header = SfzLine::new("group");

            if let Some(name) = group.attribute("name") {
                header.set("group_label", name.replace([' ', '\t', '='], "_"));
            }

            header.write(&mut out);

            let samples: Vec<Node> = group
                .children()
                .filter(|node| node.has_tag_name("sample"))
                .collect();
            let auto_length = samples
                .iter()
                .filter_map(|sample| {
                    inherited(*sample, *group, self.groups, "seqPosition")
                        .and_then(|value| value.parse::<u32>().ok())
                })
                .max()
                .unwrap_or(1);

            for sample in samples {
                match self.region(sample, *group, auto_length) {
                    Ok(line) => line.write(&mut out),
                    Err(note) => self.note(note),
                }
            }
        }

        out
    }

    fn region(&mut self, sample: Node, group: Node, auto_length: u32) -> Result<SfzLine, String> {
        let raw = sample
            .attribute("path")
            .ok_or("a sample without a path was skipped")?;
        let path =
            resolve(self.base, raw).map_err(|error| format!("a sample was skipped: {error}"))?;
        let root = sample
            .attribute("rootNote")
            .and_then(midi_note)
            .ok_or_else(|| format!("`{raw}` has no root note and was skipped"))?;
        let mut line = SfzLine::new("region");
        let groups = self.groups;
        let get = |name: &str| inherited(sample, group, groups, name);

        line.set("pitch_keycenter", root);
        line.set(
            "lokey",
            sample.attribute("loNote").and_then(midi_note).unwrap_or(0),
        );
        line.set(
            "hikey",
            sample
                .attribute("hiNote")
                .and_then(midi_note)
                .unwrap_or(127),
        );
        line.set(
            "lovel",
            sample
                .attribute("loVel")
                .and_then(|value| value.parse::<u8>().ok())
                .unwrap_or(0)
                .max(1),
        );
        line.set(
            "hivel",
            sample
                .attribute("hiVel")
                .and_then(|value| value.parse::<u8>().ok())
                .unwrap_or(127)
                .min(127),
        );

        let volume = [
            self.groups
                .attribute("globalVolume")
                .or(self.groups.attribute("volume")),
            group.attribute("groupVolume").or(group.attribute("volume")),
            sample.attribute("volume"),
        ]
        .into_iter()
        .flatten()
        .filter_map(volume_db)
        .sum::<f64>();

        if volume != 0.0 {
            line.number("volume", volume.clamp(-144.0, 24.0));
        }

        let tuning = [
            self.groups.attribute("globalTuning"),
            group.attribute("groupTuning"),
            sample.attribute("tuning"),
        ]
        .into_iter()
        .flatten()
        .filter_map(|value| value.trim().parse::<f64>().ok())
        .sum::<f64>();

        if tuning != 0.0 {
            let semitones = tuning.trunc();

            line.set("transpose", semitones as i32);
            line.set("tune", ((tuning - semitones) * 100.0).round() as i32);
        }

        let pan = [
            self.groups.attribute("globalPan"),
            group.attribute("groupPan"),
            get("pan"),
        ]
        .into_iter()
        .flatten()
        .filter_map(|value| value.trim().parse::<f64>().ok())
        .sum::<f64>()
        .clamp(-100.0, 100.0);

        if pan != 0.0 {
            line.number("pan", pan);
        }

        self.playback(&mut line, sample, group);
        self.envelope(&mut line, sample, group);
        self.sequence(&mut line, sample, group, auto_length);
        self.controllers(&mut line, sample);
        self.silencing(&mut line, sample, group);
        self.instrument.samples.insert(path.clone());
        line.sample(&path);

        Ok(line)
    }

    fn playback(&mut self, line: &mut SfzLine, sample: Node, group: Node) {
        let groups = self.groups;
        let get = |name: &str| inherited(sample, group, groups, name);
        let frames = |name: &str| {
            sample
                .attribute(name)
                .and_then(|value| value.trim().parse::<f64>().ok())
                .map(|value| value.max(0.0).round() as u64)
        };

        if let Some(start) = frames("start").filter(|start| *start > 0) {
            line.set("offset", start);
        }

        if let Some(end) = frames("end") {
            line.set("end", end);
        }

        if get("ampEnvEnabled").is_some_and(|value| value.eq_ignore_ascii_case("false")) {
            line.set("loop_mode", "one_shot");
        } else {
            let enabled = get("loopEnabled").map(|value| value.eq_ignore_ascii_case("true"));
            let points = frames("loopStart").zip(frames("loopEnd"));

            match (enabled, points) {
                (Some(false), _) => {
                    line.set("loop_mode", "no_loop");
                }
                (Some(true), _) | (None, Some(_)) => {
                    let during_release = get("loopDuringRelease")
                        .is_none_or(|value| !value.eq_ignore_ascii_case("false"));

                    line.set(
                        "loop_mode",
                        if during_release {
                            "loop_continuous"
                        } else {
                            "loop_sustain"
                        },
                    );

                    if let Some((start, end)) = points {
                        line.set("loop_start", start).set("loop_end", end);
                    }
                }
                (None, None) => {}
            }

            if get("loopCrossfade").is_some_and(|value| value.trim() != "0") {
                self.note("loop crossfades are not converted".into());
            }
        }

        if let Some(track) = get("pitchKeyTrack").and_then(|value| value.trim().parse::<f64>().ok())
        {
            line.number("pitch_keytrack", (track * 100.0).clamp(0.0, 1200.0));
        }

        match get("trigger").map(str::to_ascii_lowercase).as_deref() {
            Some("release") => {
                line.set("trigger", "release");

                if let Some(decay) = get("releaseTriggerDecay").and_then(release_decay_db) {
                    line.number("rt_decay", decay);
                }
            }
            Some("first") => {
                line.set("trigger", "first");
            }
            Some("legato") => {
                line.set("trigger", "legato");
            }
            Some("continuous") => self.note("continuous triggers play as normal notes".into()),
            _ => {}
        }

        if get("previousNotes").is_some() || get("legatoInterval").is_some() {
            self.note("legato intervals and previous-note conditions are not converted".into());
        }
    }

    fn envelope(&mut self, line: &mut SfzLine, sample: Node, group: Node) {
        let groups = self.groups;
        let get = |name: &str| {
            inherited(sample, group, groups, name)
                .and_then(|value| value.trim().parse::<f64>().ok())
        };

        for (attribute, opcode) in [
            ("attack", "ampeg_attack"),
            ("decay", "ampeg_decay"),
            ("release", "ampeg_release"),
        ] {
            if let Some(seconds) = get(attribute) {
                line.number(opcode, seconds.clamp(0.0, 100.0));
            }
        }

        if let Some(sustain) = get("sustain") {
            line.number("ampeg_sustain", (sustain * 100.0).clamp(0.0, 100.0));
        }

        if let Some(track) = get("ampVelTrack") {
            line.number("amp_veltrack", (track * 100.0).clamp(0.0, 100.0));
        }

        let curves = [
            ("attackCurve", -100.0),
            ("decayCurve", 100.0),
            ("releaseCurve", 100.0),
        ];

        if curves
            .iter()
            .any(|(name, default)| get(name).is_some_and(|value| (value - default).abs() > 0.5))
        {
            self.note("envelope curves play with the sampler's own curve shapes".into());
        }
    }

    fn sequence(&mut self, line: &mut SfzLine, sample: Node, group: Node, auto_length: u32) {
        let mode = inherited(sample, group, self.groups, "seqMode").map(str::to_ascii_lowercase);
        let position = inherited(sample, group, self.groups, "seqPosition")
            .and_then(|value| value.trim().parse::<u32>().ok())
            .unwrap_or(1)
            .max(1);
        let length = inherited(sample, group, self.groups, "seqLength")
            .and_then(|value| value.trim().parse::<u32>().ok())
            .filter(|length| *length > 0)
            .unwrap_or(auto_length)
            .max(position);

        match mode.as_deref() {
            Some("round_robin") if length > 1 => {
                line.set("seq_length", length).set("seq_position", position);
            }
            Some("random" | "true_random") if length > 1 => {
                let share = 1.0 / f64::from(length);

                line.set("lorand", format_number(share * f64::from(position - 1)));
                line.set("hirand", format_number(share * f64::from(position)));
            }
            _ => {}
        }
    }

    fn controllers(&mut self, line: &mut SfzLine, sample: Node) {
        for attribute in sample.attributes() {
            let name = attribute.name();
            let lower = name.to_ascii_lowercase();
            let (opcode, number) = if let Some(number) = lower.strip_prefix("onlocc") {
                ("on_locc", number)
            } else if let Some(number) = lower.strip_prefix("onhicc") {
                ("on_hicc", number)
            } else if let Some(number) = lower.strip_prefix("locc") {
                ("locc", number)
            } else if let Some(number) = lower.strip_prefix("hicc") {
                ("hicc", number)
            } else {
                continue;
            };
            let (Ok(controller), Ok(value)) = (
                number.parse::<u8>(),
                attribute.value().trim().parse::<i32>(),
            ) else {
                continue;
            };

            if controller <= 127 && (0..=127).contains(&value) {
                line.set(&format!("{opcode}{controller}"), value);
            }
        }
    }

    fn silencing(&mut self, line: &mut SfzLine, sample: Node, group: Node) {
        let tags = |node: Node| node.attribute("tags").map(split_list).unwrap_or_default();
        let own = tags(sample)
            .into_iter()
            .chain(tags(group))
            .find_map(|tag| self.tags.get(&tag).copied());
        let silenced_by = inherited(sample, group, self.groups, "silencedByTags")
            .map(split_list)
            .unwrap_or_default()
            .into_iter()
            .find_map(|tag| self.tags.get(&tag).copied());

        if let Some(own) = own {
            line.set("group", own);
        }

        if let Some(by) = silenced_by {
            line.set("off_by", by);

            let fast = inherited(sample, group, self.groups, "silencingMode")
                .is_none_or(|mode| !mode.eq_ignore_ascii_case("normal"));

            line.set("off_mode", if fast { "fast" } else { "normal" });
        }
    }

    fn note(&mut self, note: String) {
        if !self.instrument.notes.contains(&note) {
            self.instrument.notes.push(note);
        }
    }

    fn note_unconverted(&mut self, root: Node) {
        for (element, note) in [
            (
                "effects",
                "effects are not converted (the track's own mix plays instead)",
            ),
            ("modulators", "modulators are not converted"),
            ("ui", "the preset's controls are not converted"),
        ] {
            if child(root, element)
                .is_some_and(|node| node.children().any(|child| child.is_element()))
            {
                self.note(note.into());
            }
        }
    }
}

struct KeyswitchStates {
    initial: State,
    switched: Vec<(u8, State)>,
}

#[derive(Clone, Debug)]
struct State {
    groups: BTreeMap<usize, bool>,
    tags: BTreeMap<String, bool>,
}

impl KeyswitchStates {
    fn read(root: Node, group_nodes: &[Node]) -> Self {
        let groups = group_nodes
            .iter()
            .enumerate()
            .map(|(index, group)| {
                (
                    index,
                    group
                        .attribute("enabled")
                        .is_none_or(|value| !value.eq_ignore_ascii_case("false")),
                )
            })
            .collect();
        let tags = child(root, "tags")
            .map(|tags| {
                tags.children()
                    .filter(|node| node.has_tag_name("tag"))
                    .filter_map(|tag| {
                        Some((
                            tag.attribute("name")?.to_owned(),
                            tag.attribute("enabled")
                                .is_none_or(|value| !value.eq_ignore_ascii_case("false")),
                        ))
                    })
                    .collect()
            })
            .unwrap_or_default();
        let initial = State { groups, tags };
        let mut switched = Vec::new();

        for note in child(root, "midi")
            .into_iter()
            .flat_map(|midi| midi.children().filter(|node| node.has_tag_name("note")))
        {
            let Some(key) = note.attribute("note").and_then(midi_note) else {
                continue;
            };
            let mut state = initial.clone();
            let mut switches = false;

            for binding in note.children().filter(|node| node.has_tag_name("binding")) {
                let value = binding
                    .attribute("translationValue")
                    .map(|value| value.eq_ignore_ascii_case("true"));
                let parameter = binding.attribute("parameter").unwrap_or("");

                match (binding.attribute("level"), parameter, value) {
                    (Some("group"), "ENABLED", Some(enabled)) => {
                        let index = binding
                            .attribute("groupIndex")
                            .or(binding.attribute("position"))
                            .and_then(|value| value.parse::<usize>().ok());

                        if let Some(index) = index.filter(|index| *index < group_nodes.len()) {
                            state.groups.insert(index, enabled);
                            switches = true;
                        }
                    }
                    (Some("tag"), "TAG_ENABLED", Some(enabled)) => {
                        if let Some(tag) = binding.attribute("identifier") {
                            state.tags.insert(tag.to_owned(), enabled);
                            switches = true;
                        }
                    }
                    _ => {}
                }
            }

            if switches {
                switched.push((key, state));
            }
        }

        Self { initial, switched }
    }

    fn playing(&self, state: &State, group_nodes: &[Node]) -> BTreeSet<usize> {
        group_nodes
            .iter()
            .enumerate()
            .filter(|(index, group)| {
                state.groups.get(index).copied().unwrap_or(true)
                    && group
                        .attribute("tags")
                        .map(split_list)
                        .unwrap_or_default()
                        .iter()
                        .all(|tag| state.tags.get(tag).copied().unwrap_or(true))
            })
            .map(|(index, _)| index)
            .collect()
    }

    fn layers(
        &self,
        group_nodes: &[Node],
        default: &BTreeSet<usize>,
    ) -> Vec<(String, BTreeSet<usize>)> {
        let sets: Vec<BTreeSet<usize>> = self
            .switched
            .iter()
            .map(|(_, state)| self.playing(state, group_nodes))
            .filter(|set| !set.is_empty())
            .collect();
        let everywhere: BTreeSet<usize> = sets.iter().fold(default.clone(), |common, set| {
            common.intersection(set).copied().collect()
        });
        let mut layers: Vec<(String, BTreeSet<usize>)> = Vec::new();

        for set in sets {
            let distinctive: Vec<String> = set
                .difference(&everywhere)
                .flat_map(|index| words(group_nodes[*index]))
                .collect();
            let Some(name) = articulation_of(&distinctive) else {
                continue;
            };

            if layers
                .iter()
                .any(|(taken, other)| taken == name || *other == set)
                || layers.len() >= MAX_LAYERS
            {
                continue;
            }

            layers.push((name.to_owned(), set));
        }

        layers
    }
}

fn inherited<'a>(
    sample: Node<'a, '_>,
    group: Node<'a, '_>,
    groups: Node<'a, '_>,
    name: &str,
) -> Option<&'a str> {
    sample
        .attribute(name)
        .or_else(|| group.attribute(name))
        .or_else(|| groups.attribute(name))
}

fn words(group: Node) -> Vec<String> {
    group
        .attribute("name")
        .into_iter()
        .map(str::to_owned)
        .chain(group.attribute("tags").map(split_list).unwrap_or_default())
        .collect()
}

fn tag_ids(group_nodes: &[Node]) -> BTreeMap<String, usize> {
    let mut ids = BTreeMap::new();

    for node in group_nodes.iter().flat_map(|group| {
        std::iter::once(*group).chain(
            group
                .children()
                .filter(|child| child.has_tag_name("sample")),
        )
    }) {
        for tag in node.attribute("tags").map(split_list).unwrap_or_default() {
            let next = ids.len() + 1;

            ids.entry(tag).or_insert(next);
        }
    }

    ids
}

fn child<'a, 'input>(node: Node<'a, 'input>, name: &str) -> Option<Node<'a, 'input>> {
    node.children().find(|child| child.has_tag_name(name))
}

fn split_list(value: &str) -> Vec<String> {
    value
        .split(',')
        .map(str::trim)
        .filter(|tag| !tag.is_empty())
        .map(str::to_owned)
        .collect()
}

fn volume_db(raw: &str) -> Option<f64> {
    let raw = raw.trim();
    let lower = raw.to_ascii_lowercase();

    if let Some(db) = lower.strip_suffix("db") {
        return db.trim().parse::<f64>().ok();
    }

    raw.parse::<f64>().ok().map(gain_db)
}

fn release_decay_db(raw: &str) -> Option<f64> {
    let lower = raw.trim().to_ascii_lowercase();

    if let Some(db) = lower.strip_suffix("db") {
        return db.trim().parse::<f64>().ok().map(f64::abs);
    }

    lower
        .parse::<f64>()
        .ok()
        .filter(|factor| *factor > 0.0 && *factor < 1.0)
        .map(|factor| -gain_db(factor))
}

fn preset_name(preset: &str) -> String {
    let file = preset.rsplit('/').next().unwrap_or(preset);

    file.strip_suffix(".dspreset").unwrap_or(file).to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    const PRESET: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<DecentSampler minVersion="1.0.0">
  <ui><tab><labeled-knob parameterName="Tone"/></tab></ui>
  <groups volume="-6dB" attack="0.01" release="0.8" seqMode="round_robin" ampVelTrack="0.8">
    <group name="Sustain" tags="sustain" groupTuning="0.25">
      <sample path="Samples/C3_rr1.wav" rootNote="60" loNote="58" hiNote="62" seqPosition="1" loopStart="100" loopEnd="2000" loopEnabled="true"/>
      <sample path="Samples/C3_rr2.wav" rootNote="60" loNote="58" hiNote="62" seqPosition="2" volume="0.5"/>
    </group>
    <group name="Staccato" tags="stacc" enabled="false">
      <sample path="../Shared/C3_st.wav" rootNote="C3" loVel="1" hiVel="90" silencedByTags="sustain"/>
    </group>
    <group name="Release noise" trigger="release" releaseTriggerDecay="6dB">
      <sample path="Samples/rel.wav" rootNote="60"/>
    </group>
  </groups>
  <effects><effect type="reverb"/></effects>
  <midi>
    <note note="24"><binding type="general" level="group" groupIndex="0" parameter="ENABLED" translation="fixed_value" translationValue="true"/><binding type="general" level="group" groupIndex="1" parameter="ENABLED" translation="fixed_value" translationValue="false"/></note>
    <note note="25"><binding type="general" level="group" groupIndex="0" parameter="ENABLED" translation="fixed_value" translationValue="false"/><binding type="general" level="group" groupIndex="1" parameter="ENABLED" translation="fixed_value" translationValue="true"/></note>
  </midi>
</DecentSampler>"#;

    #[test]
    fn groups_round_robins_loops_release_triggers_and_keyswitches_convert() {
        let converted = convert("Strings/Presets/Violin.dspreset", PRESET).unwrap();

        assert_eq!(converted.name, "Violin");
        assert!(converted.sfz.contains("<group> group_label=Sustain"));
        assert!(converted.sfz.contains(
            "pitch_keycenter=60 lokey=58 hikey=62 lovel=1 hivel=127 volume=-6 transpose=0 tune=25"
        ));
        assert!(converted
            .sfz
            .contains("loop_mode=loop_continuous loop_start=100 loop_end=2000"));
        assert!(converted.sfz.contains("seq_length=2 seq_position=2"));
        assert!(converted.sfz.contains("volume=-12.021"));
        assert!(converted.sfz.contains("trigger=release rt_decay=6"));
        assert!(converted.sfz.contains("amp_veltrack=80"));
        assert!(converted
            .sfz
            .ends_with("sample=Strings/Presets/Samples/rel.wav\n"));
        assert!(!converted.sfz.contains("C3_st.wav"));
        assert_eq!(
            converted
                .layers
                .iter()
                .map(|layer| layer.name.as_str())
                .collect::<Vec<_>>(),
            vec!["sustain", "staccato"]
        );
        assert_eq!(converted.default_articulation.as_deref(), Some("sustain"));

        let staccato = &converted.layers[1].sfz;

        assert!(staccato.contains("sample=Strings/Shared/C3_st.wav"));
        assert!(staccato.contains("off_by=1 off_mode=fast"));
        assert!(!staccato.contains("C3_rr1.wav"));
        assert!(staccato.contains("rel.wav"));
        assert!(converted.samples.contains("Strings/Shared/C3_st.wav"));
        assert!(converted
            .notes
            .iter()
            .any(|note| note.starts_with("effects")));
        assert!(converted
            .notes
            .iter()
            .any(|note| note.starts_with("the preset's controls")));
    }

    #[test]
    fn broken_and_escaping_presets_are_refused_or_skipped() {
        assert!(convert("a.dspreset", "<Other/>").is_err());
        assert!(convert("a.dspreset", "not xml").is_err());

        let escaping = r#"<DecentSampler><groups><group><sample path="../../x.wav" rootNote="60"/></group></groups></DecentSampler>"#;

        assert!(convert("a.dspreset", escaping)
            .unwrap_err()
            .contains("no samples"));
    }
}
