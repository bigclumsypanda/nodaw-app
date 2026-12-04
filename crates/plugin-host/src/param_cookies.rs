// clap-juce-extensions builds (Odin 2) use the event cookie without a null check: every event carries the plugin's cookie.

use clack_extensions::params::{ParamInfoBuffer, PluginParams};
use clack_host::events::event_types::ParamValueEvent;
use clack_host::prelude::*;
use clack_host::utils::Cookie;

use crate::handlers::SidecarHost;

#[derive(Default)]
pub struct ParamCookies(Vec<(u32, Cookie)>);

impl ParamCookies {
    pub fn read(instance: &mut PluginInstance<SidecarHost>) -> Self {
        let handle = instance.plugin_handle();
        let Some(extension) = handle.get_extension::<PluginParams>() else {
            return Self::default();
        };
        let mut buffer = ParamInfoBuffer::new();
        let mut cookies = Vec::new();

        for index in 0..extension.count(&handle) {
            if let Some(info) = extension.get_info(&handle, index, &mut buffer) {
                cookies.push((info.id.get(), info.cookie));
            }
        }

        cookies.sort_by_key(|(id, _)| *id);

        Self(cookies)
    }

    pub fn event(&self, time: u32, id: u32, value: f64) -> ParamValueEvent {
        let cookie = self
            .0
            .binary_search_by_key(&id, |(known, _)| *known)
            .map_or(Cookie::empty(), |index| self.0[index].1);
        let event = ParamValueEvent::new(time, ClapId::new(id), Pckn::match_all(), value);

        // SAFETY: the cookie is the plugin's own, read from its parameter list
        // since the last full rescan.
        unsafe { event.with_cookie(cookie) }
    }
}
