use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Default, PartialEq)]
pub struct Chokes {
    pub group: BTreeMap<usize, usize>,
    pub off_by: BTreeMap<usize, usize>,
    pub notes: Vec<String>,
}

impl Chokes {
    pub fn of(parts: &[usize], stops: &[(usize, usize)], names: &BTreeMap<usize, String>) -> Self {
        let mut chokers: BTreeMap<usize, BTreeSet<usize>> = BTreeMap::new();

        for (by, choked) in stops {
            if by != choked {
                chokers.entry(*choked).or_default().insert(*by);
            }
        }

        let mut chokes = Self {
            group: parts.iter().map(|part| (*part, *part)).collect(),
            ..Self::default()
        };
        let name = |part: &usize| names.get(part).cloned().unwrap_or_default();

        for (choked, by) in &chokers {
            let target = by
                .iter()
                .map(|part| chokes.group[part])
                .min()
                .unwrap_or(*choked);
            let mut kept = Vec::new();

            for part in by {
                let current = chokes.group[part];

                if current != *part && current != target {
                    chokes.notes.push(format!(
                        "{} no longer stops {}: an SFZ group can follow only one choke set",
                        name(part),
                        name(choked)
                    ));
                    continue;
                }

                chokes.group.insert(*part, target);
                kept.push(*part);
            }

            if !kept.is_empty() {
                chokes.off_by.insert(*choked, target);
            }
        }

        chokes
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn instruments_stopping_the_same_one_share_its_off_by_group() {
        let names = BTreeMap::from([
            (2, "Open".to_owned()),
            (3, "Closed".to_owned()),
            (4, "Pedal".to_owned()),
            (5, "Crash".to_owned()),
        ]);
        let chokes = Chokes::of(&[1, 2, 3, 4, 5], &[(3, 2), (4, 2)], &names);

        assert_eq!(chokes.group[&3], 3);
        assert_eq!(chokes.group[&4], 3);
        assert_eq!(chokes.off_by, BTreeMap::from([(2, 3)]));
        assert!(chokes.notes.is_empty());

        let conflicting = Chokes::of(&[1, 2, 3, 4, 5], &[(3, 2), (4, 2), (1, 5), (4, 5)], &names);

        assert_eq!(conflicting.off_by[&5], 1);
        assert!(
            conflicting.notes[0].contains("Pedal no longer stops Crash"),
            "{:?}",
            conflicting.notes
        );
    }
}
