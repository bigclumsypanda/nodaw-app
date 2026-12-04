use super::Vst3Plugin;

impl Vst3Plugin {
    pub(super) fn load_program(&mut self, key: &str) -> Result<(), String> {
        let mut parts = key
            .strip_prefix("program:")
            .ok_or("unknown preset key")?
            .split(':');
        let list: i32 = parts
            .next()
            .and_then(|part| part.parse().ok())
            .ok_or("unknown preset key")?;
        let index: usize = parts
            .next()
            .and_then(|part| part.parse().ok())
            .ok_or("unknown preset key")?;
        let lists = self.instance.program_lists();
        let found = lists
            .iter()
            .find(|candidate| candidate.id == list)
            .ok_or("the plugin has no such program list")?;
        let param = found
            .param
            .ok_or("the plugin cannot switch programs from the host")?;

        if index >= found.programs.len() {
            return Err("the plugin has no such program".into());
        }

        let value = if found.programs.len() > 1 {
            index as f64 / (found.programs.len() - 1) as f64
        } else {
            0.0
        };

        self.instance.set_normalized(param, value);
        self.queue(param, value)
    }
}
