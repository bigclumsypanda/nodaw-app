// Windows opens the default endpoint by id: cpal's default handle failed with RPC_E_CHANGED_MODE on the supervisor thread.

#[cfg_attr(windows, path = "windows.rs")]
#[cfg_attr(not(windows), path = "follow.rs")]
mod sys;

pub(crate) use sys::{current_id, open};
