#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct WindowSize {
    pub width: u32,
    pub height: u32,
}

use x11rb::connection::Connection;
use x11rb::properties::WmSizeHints;
use x11rb::protocol::xproto::{
    AtomEnum, ConfigureWindowAux, ConnectionExt as _, CreateWindowAux, EventMask, PropMode,
    WindowClass,
};
use x11rb::protocol::Event;
use x11rb::rust_connection::RustConnection;
use x11rb::wrapper::ConnectionExt as _;

pub enum WindowEvent {
    Closed,
    Resized(WindowSize),
}

pub struct HostWindow {
    connection: RustConnection,
    window: u32,
    delete: u32,
    size: std::cell::Cell<(u16, u16)>,
    fixed: bool,
}

fn fail(error: impl std::fmt::Display) -> String {
    format!("cannot open the editor window: {error}")
}

impl HostWindow {
    pub fn create(title: &str, size: WindowSize, resizable: bool) -> Result<Self, String> {
        let (connection, screen) = x11rb::connect(None).map_err(fail)?;
        let root = connection.setup().roots[screen].clone();
        let window = connection.generate_id().map_err(fail)?;
        let width = size.width.clamp(64, 8_192) as u16;
        let height = size.height.clamp(64, 8_192) as u16;
        let intern = |name: &[u8]| -> Result<u32, String> {
            Ok(connection
                .intern_atom(false, name)
                .map_err(fail)?
                .reply()
                .map_err(fail)?
                .atom)
        };
        let protocols = intern(b"WM_PROTOCOLS")?;
        let delete = intern(b"WM_DELETE_WINDOW")?;
        let net_name = intern(b"_NET_WM_NAME")?;
        let utf8 = intern(b"UTF8_STRING")?;

        connection
            .create_window(
                x11rb::COPY_DEPTH_FROM_PARENT,
                window,
                root.root,
                0,
                0,
                width,
                height,
                0,
                WindowClass::INPUT_OUTPUT,
                0,
                &CreateWindowAux::new()
                    .background_pixel(root.black_pixel)
                    .event_mask(EventMask::STRUCTURE_NOTIFY),
            )
            .map_err(fail)?;
        connection
            .change_property32(
                PropMode::REPLACE,
                window,
                protocols,
                AtomEnum::ATOM,
                &[delete],
            )
            .map_err(fail)?;
        connection
            .change_property8(
                PropMode::REPLACE,
                window,
                AtomEnum::WM_NAME,
                AtomEnum::STRING,
                title.as_bytes(),
            )
            .map_err(fail)?;
        connection
            .change_property8(PropMode::REPLACE, window, net_name, utf8, title.as_bytes())
            .map_err(fail)?;
        connection
            .change_property8(
                PropMode::REPLACE,
                window,
                AtomEnum::WM_CLASS,
                AtomEnum::STRING,
                b"nodaw-plugin-editor\0NoDAW\0",
            )
            .map_err(fail)?;

        if !resizable {
            fix_size(&connection, window, width, height).map_err(fail)?;
        }

        connection.map_window(window).map_err(fail)?;
        connection.flush().map_err(fail)?;

        Ok(Self {
            connection,
            window,
            delete,
            size: std::cell::Cell::new((width, height)),
            fixed: !resizable,
        })
    }

    pub fn id(&self) -> u32 {
        self.window
    }

    pub fn resize(&self, size: WindowSize) {
        let width = size.width.clamp(64, 8_192);
        let height = size.height.clamp(64, 8_192);

        self.size.set((width as u16, height as u16));

        // The window manager clamps a fixed window to its hints, so they move first.
        if self.fixed {
            let _ = fix_size(&self.connection, self.window, width as u16, height as u16);
        }

        let _ = self.connection.configure_window(
            self.window,
            &ConfigureWindowAux::new().width(width).height(height),
        );
        let _ = self.connection.flush();
    }

    pub fn poll(&self) -> Vec<WindowEvent> {
        let mut events = Vec::new();

        while let Ok(Some(event)) = self.connection.poll_for_event() {
            match event {
                Event::ClientMessage(message)
                    if message.window == self.window
                        && message.data.as_data32()[0] == self.delete =>
                {
                    events.push(WindowEvent::Closed);
                }
                Event::DestroyNotify(notice) if notice.window == self.window => {
                    events.push(WindowEvent::Closed);
                }
                Event::ConfigureNotify(notice)
                    if notice.window == self.window
                        && (notice.width, notice.height) != self.size.get() =>
                {
                    self.size.set((notice.width, notice.height));
                    events.push(WindowEvent::Resized(WindowSize {
                        width: u32::from(notice.width),
                        height: u32::from(notice.height),
                    }));
                }
                _ => {}
            }
        }

        events
    }
}

fn fix_size(
    connection: &RustConnection,
    window: u32,
    width: u16,
    height: u16,
) -> Result<(), x11rb::errors::ReplyOrIdError> {
    let fixed = Some((i32::from(width), i32::from(height)));
    let hints = WmSizeHints {
        min_size: fixed,
        max_size: fixed,
        ..WmSizeHints::default()
    };

    hints.set_normal_hints(connection, window)?;

    Ok(())
}

impl Drop for HostWindow {
    fn drop(&mut self) {
        let _ = self.connection.destroy_window(self.window);
        let _ = self.connection.flush();
    }
}
