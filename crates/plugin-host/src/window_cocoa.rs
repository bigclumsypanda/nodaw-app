use std::ffi::c_void;

use objc2::rc::Retained;
use objc2::MainThreadMarker;
use objc2_app_kit::{
    NSApplication, NSApplicationActivationPolicy, NSBackingStoreType, NSWindow, NSWindowStyleMask,
};
use objc2_foundation::{NSPoint, NSRect, NSSize, NSString};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct WindowSize {
    pub width: u32,
    pub height: u32,
}

pub enum WindowEvent {
    Closed,
    Resized(WindowSize),
}

pub struct HostWindow {
    window: Retained<NSWindow>,
    size: std::cell::Cell<WindowSize>,
}

fn fail(error: impl std::fmt::Display) -> String {
    format!("cannot open the editor window: {error}")
}

fn clamped(size: WindowSize) -> WindowSize {
    WindowSize {
        width: size.width.clamp(64, 8_192),
        height: size.height.clamp(64, 8_192),
    }
}

impl HostWindow {
    pub fn create(title: &str, size: WindowSize, resizable: bool) -> Result<Self, String> {
        let main = MainThreadMarker::new().ok_or_else(|| fail("not on the main thread"))?;

        crate::main_loop::start_application(main);

        let size = clamped(size);
        let mut style = NSWindowStyleMask::Titled
            | NSWindowStyleMask::Closable
            | NSWindowStyleMask::Miniaturizable;

        if resizable {
            style |= NSWindowStyleMask::Resizable;
        }

        let frame = NSRect::new(
            NSPoint::new(0.0, 0.0),
            NSSize::new(f64::from(size.width), f64::from(size.height)),
        );
        // SAFETY: a plain window created on the main thread; it is kept alive
        // by `Retained` and closed explicitly (`releasedWhenClosed` off).
        let window = unsafe {
            NSWindow::initWithContentRect_styleMask_backing_defer(
                main.alloc(),
                frame,
                style,
                NSBackingStoreType::Buffered,
                false,
            )
        };

        // SAFETY: the window outlives every close through `Retained`.
        unsafe {
            window.setReleasedWhenClosed(false);
        }

        window.setTitle(&NSString::from_str(title));
        window.center();
        window.makeKeyAndOrderFront(None);
        window.orderFrontRegardless();
        NSApplication::sharedApplication(main).activate();

        Ok(Self {
            window,
            size: std::cell::Cell::new(size),
        })
    }

    pub fn view(&self) -> Result<*mut c_void, String> {
        self.window
            .contentView()
            .map(|view| Retained::as_ptr(&view) as *mut c_void)
            .ok_or_else(|| fail("the window has no content view"))
    }

    pub fn resize(&self, size: WindowSize) {
        let size = clamped(size);

        self.size.set(size);
        self.window
            .setContentSize(NSSize::new(f64::from(size.width), f64::from(size.height)));
    }

    pub fn poll(&self) -> Vec<WindowEvent> {
        if !self.window.isVisible() && !self.window.isMiniaturized() {
            return vec![WindowEvent::Closed];
        }

        let content = self.window.contentRectForFrameRect(self.window.frame());
        let now = WindowSize {
            width: content.size.width.round().max(1.0) as u32,
            height: content.size.height.round().max(1.0) as u32,
        };

        if now == self.size.get() {
            return Vec::new();
        }

        self.size.set(now);

        vec![WindowEvent::Resized(now)]
    }
}

impl Drop for HostWindow {
    fn drop(&mut self) {
        self.window.orderOut(None);
        self.window.close();
    }
}

pub fn application(main: MainThreadMarker) -> Retained<NSApplication> {
    let application = NSApplication::sharedApplication(main);

    application.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
    application.finishLaunching();

    application
}
