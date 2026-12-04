use std::cell::Cell;

use serde_json::{Map, Value};

pub(crate) const MAX_CHANNELS: usize = 256;
pub(crate) const MAX_KERNEL: usize = 64;
pub(crate) const MAX_DILATION: usize = 1 << 16;
pub(crate) const MAX_LAYERS: usize = 128;
pub(crate) const MAX_MEMORY: usize = 4 << 20;

pub(crate) struct WeightReader<'a> {
    weights: &'a [f32],
    position: usize,
    memory: &'a Cell<usize>,
}

impl<'a> WeightReader<'a> {
    pub(crate) fn new(weights: &'a [f32], memory: &'a Cell<usize>) -> Self {
        Self {
            weights,
            position: 0,
            memory,
        }
    }

    pub(crate) fn reserve(&self, floats: usize) -> Result<(), String> {
        let left = self.memory.get();

        if floats > left {
            return Err("the model needs too much memory".into());
        }

        self.memory.set(left - floats);
        Ok(())
    }

    pub(crate) fn take(&mut self, count: usize) -> Result<&'a [f32], String> {
        let end = self
            .position
            .checked_add(count)
            .filter(|end| *end <= self.weights.len())
            .ok_or_else(|| {
                format!(
                    "the model needs more than the {} weights it carries",
                    self.weights.len()
                )
            })?;
        let slice = &self.weights[self.position..end];
        self.position = end;
        Ok(slice)
    }

    pub(crate) fn one(&mut self) -> Result<f32, String> {
        Ok(self.take(1)?[0])
    }

    pub(crate) fn finish(self) -> Result<(), String> {
        if self.position == self.weights.len() {
            Ok(())
        } else {
            Err(format!(
                "the model uses {} weights but carries {}",
                self.position,
                self.weights.len()
            ))
        }
    }
}

pub(crate) struct Config<'a> {
    object: &'a Map<String, Value>,
    what: &'static str,
}

impl<'a> Config<'a> {
    pub(crate) fn new(value: &'a Value, what: &'static str) -> Result<Self, String> {
        value
            .as_object()
            .map(|object| Self { object, what })
            .ok_or_else(|| format!("{what} config must be an object"))
    }

    pub(crate) fn get(&self, key: &str) -> Option<&'a Value> {
        self.object.get(key).filter(|value| !value.is_null())
    }

    pub(crate) fn has(&self, key: &str) -> bool {
        self.get(key).is_some()
    }

    pub(crate) fn count(&self, key: &str, max: usize) -> Result<usize, String> {
        self.get(key)
            .ok_or_else(|| format!("{} config lacks `{key}`", self.what))
            .and_then(|value| {
                count(value, max).map_err(|error| format!("{} `{key}`: {error}", self.what))
            })
    }

    pub(crate) fn count_or(&self, key: &str, default: usize, max: usize) -> Result<usize, String> {
        if self.has(key) {
            self.count(key, max)
        } else {
            Ok(default)
        }
    }

    pub(crate) fn flag(&self, key: &str) -> Result<bool, String> {
        self.get(key)
            .and_then(Value::as_bool)
            .ok_or_else(|| format!("{} config lacks the flag `{key}`", self.what))
    }

    pub(crate) fn flag_or(&self, key: &str, default: bool) -> Result<bool, String> {
        if self.has(key) {
            self.flag(key)
        } else {
            Ok(default)
        }
    }

    pub(crate) fn counts(&self, key: &str, max: usize) -> Result<Vec<usize>, String> {
        let values = self
            .get(key)
            .and_then(Value::as_array)
            .ok_or_else(|| format!("{} config lacks the list `{key}`", self.what))?;

        if values.is_empty() || values.len() > MAX_LAYERS {
            return Err(format!(
                "{} `{key}` must list 1..={MAX_LAYERS} values",
                self.what
            ));
        }

        values
            .iter()
            .map(|value| {
                count(value, max).map_err(|error| format!("{} `{key}`: {error}", self.what))
            })
            .collect()
    }
}

fn count(value: &Value, max: usize) -> Result<usize, String> {
    value
        .as_u64()
        .and_then(|value| usize::try_from(value).ok())
        .filter(|value| (1..=max).contains(value))
        .ok_or_else(|| format!("must be a whole number within 1..={max}"))
}
