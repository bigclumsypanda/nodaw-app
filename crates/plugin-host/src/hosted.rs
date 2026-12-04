use nodaw_plugin_ipc::control::{KeyswitchInfo, ParamInfo, ParamPage, ParamValue};

pub struct LoadedInfo {
    pub latency: u32,
    pub params: Vec<ParamInfo>,
    pub name: String,
    pub vendor: String,
}

pub trait Hosted {
    fn loaded(&mut self) -> LoadedInfo;

    fn activate(&mut self) -> Result<(), String>;

    fn deactivate(&mut self) -> Result<(), String>;

    fn set_offline(&mut self, offline: bool) -> Result<(), String>;

    fn set_state(&mut self, state: &[u8]) -> Result<(), String>;

    fn get_state(&mut self) -> Result<Option<Vec<u8>>, String>;

    fn load_preset(&mut self, file: Option<&str>, key: Option<&str>) -> Result<(), String>;

    fn load_state_file(&mut self, bytes: &[u8]) -> Result<(), String>;

    fn set_param(&mut self, id: u32, value: f64) -> Result<(), String>;

    fn params(&mut self) -> Vec<ParamValue>;

    fn describe_params(&mut self) -> Vec<ParamInfo>;

    fn param_pages(&mut self) -> Vec<ParamPage> {
        Vec::new()
    }

    fn param_from_text(&mut self, id: u32, text: &str) -> Option<f64>;

    fn param_to_text(&mut self, id: u32, value: f64) -> Option<String>;

    fn info(&mut self) -> (u32, Option<u32>);

    fn reset(&mut self);

    fn open_gui(&mut self, title: &str) -> Result<bool, String>;

    fn close_gui(&mut self);

    fn service(&mut self);

    fn keyswitches(&mut self) -> Vec<KeyswitchInfo> {
        Vec::new()
    }
}
