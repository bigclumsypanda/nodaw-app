use std::cell::RefCell;
use std::sync::OnceLock;

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    AdjustWindowRectEx, CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW,
    LoadCursorW, PeekMessageW, RegisterClassExW, SetForegroundWindow, SetWindowPos, ShowWindow,
    TranslateMessage, CS_HREDRAW, CS_VREDRAW, CW_USEDEFAULT, IDC_ARROW, MSG, PM_REMOVE,
    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOZORDER, SW_SHOW, WM_CLOSE, WM_SIZE, WNDCLASSEXW, WS_CAPTION,
    WS_CLIPCHILDREN, WS_MINIMIZEBOX, WS_OVERLAPPEDWINDOW, WS_SYSMENU,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct WindowSize {
    pub width: u32,
    pub height: u32,
}

pub enum WindowEvent {
    Closed,
    Resized(WindowSize),
}

thread_local! {
    static EVENTS: RefCell<Vec<(HWND, WindowEvent)>> = const { RefCell::new(Vec::new()) };
}

pub struct HostWindow {
    window: HWND,
    style: u32,
    size: std::cell::Cell<(u32, u32)>,
}

fn fail(what: &str) -> String {
    format!("cannot open the editor window: {what}")
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn class() -> Option<&'static [u16]> {
    static CLASS: OnceLock<Option<Vec<u16>>> = OnceLock::new();

    CLASS
        .get_or_init(|| {
            let name = wide("NoDAWPluginEditor");
            // SAFETY: a class with this module, the arrow cursor and our procedure.
            let registered = unsafe {
                let class = WNDCLASSEXW {
                    cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
                    style: CS_HREDRAW | CS_VREDRAW,
                    lpfnWndProc: Some(procedure),
                    cbClsExtra: 0,
                    cbWndExtra: 0,
                    hInstance: GetModuleHandleW(std::ptr::null()),
                    hIcon: std::ptr::null_mut(),
                    hCursor: LoadCursorW(std::ptr::null_mut(), IDC_ARROW),
                    hbrBackground: std::ptr::null_mut(),
                    lpszMenuName: std::ptr::null(),
                    lpszClassName: name.as_ptr(),
                    hIconSm: std::ptr::null_mut(),
                };

                RegisterClassExW(&class)
            };

            (registered != 0).then_some(name)
        })
        .as_deref()
}

unsafe extern "system" fn procedure(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match message {
        WM_CLOSE => {
            EVENTS.with(|events| events.borrow_mut().push((window, WindowEvent::Closed)));

            0
        }
        WM_SIZE => {
            let width = (lparam & 0xffff) as u32;
            let height = ((lparam >> 16) & 0xffff) as u32;

            if width > 0 && height > 0 {
                EVENTS.with(|events| {
                    events
                        .borrow_mut()
                        .push((window, WindowEvent::Resized(WindowSize { width, height })))
                });
            }

            // SAFETY: the default handling of the message.
            unsafe { DefWindowProcW(window, message, wparam, lparam) }
        }
        // SAFETY: as above.
        _ => unsafe { DefWindowProcW(window, message, wparam, lparam) },
    }
}

pub fn pump() {
    // SAFETY: the standard message loop of the thread that made the windows.
    unsafe {
        let mut message: MSG = std::mem::zeroed();

        while PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    }
}

impl HostWindow {
    pub fn create(title: &str, size: WindowSize, resizable: bool) -> Result<Self, String> {
        let window = Self::make(title, size, resizable)?;

        // SAFETY: the window just made.
        unsafe {
            ShowWindow(window.window, SW_SHOW);
            SetForegroundWindow(window.window);
        }

        Ok(window)
    }

    pub fn create_hidden(size: WindowSize) -> Result<Self, String> {
        Self::make("", size, false)
    }

    fn make(title: &str, size: WindowSize, resizable: bool) -> Result<Self, String> {
        let class = class().ok_or_else(|| fail("the window class did not register"))?;
        let style = if resizable {
            WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN
        } else {
            WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN
        };
        let (width, height) = Self::outer(style, size);
        let title = wide(title);
        // SAFETY: a top-level window of our class; null parent, menu and data.
        let window = unsafe {
            CreateWindowExW(
                0,
                class.as_ptr(),
                title.as_ptr(),
                style,
                CW_USEDEFAULT,
                CW_USEDEFAULT,
                width,
                height,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                GetModuleHandleW(std::ptr::null()),
                std::ptr::null(),
            )
        };

        if window.is_null() {
            return Err(fail("the window could not be created"));
        }

        Ok(Self {
            window,
            style,
            size: std::cell::Cell::new((size.width, size.height)),
        })
    }

    fn outer(style: u32, size: WindowSize) -> (i32, i32) {
        let mut rect = RECT {
            left: 0,
            top: 0,
            right: size.width.clamp(64, 8_192) as i32,
            bottom: size.height.clamp(64, 8_192) as i32,
        };

        // SAFETY: plain arithmetic on the rectangle.
        unsafe {
            AdjustWindowRectEx(&mut rect, style, 0, 0);
        }

        (rect.right - rect.left, rect.bottom - rect.top)
    }

    pub fn hwnd(&self) -> HWND {
        self.window
    }

    pub fn resize(&self, size: WindowSize) {
        let size = WindowSize {
            width: size.width.clamp(64, 8_192),
            height: size.height.clamp(64, 8_192),
        };

        if self.size.get() == (size.width, size.height) {
            return;
        }

        self.size.set((size.width, size.height));

        let (width, height) = Self::outer(self.style, size);

        // SAFETY: our window; only its size changes.
        unsafe {
            SetWindowPos(
                self.window,
                std::ptr::null_mut(),
                0,
                0,
                width,
                height,
                SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
    }

    pub fn poll(&self) -> Vec<WindowEvent> {
        pump();

        let mine: Vec<WindowEvent> = EVENTS.with(|events| {
            let mut events = events.borrow_mut();
            let (mine, others): (Vec<_>, Vec<_>) = events
                .drain(..)
                .partition(|(window, _)| *window == self.window);

            *events = others;
            mine.into_iter().map(|(_, event)| event).collect()
        });

        mine.into_iter()
            .filter(|event| match event {
                WindowEvent::Resized(size) => {
                    let changed = self.size.get() != (size.width, size.height);

                    self.size.set((size.width, size.height));
                    changed
                }
                WindowEvent::Closed => true,
            })
            .collect()
    }
}

impl Drop for HostWindow {
    fn drop(&mut self) {
        // SAFETY: our window; the plugin's view was removed before.
        unsafe {
            DestroyWindow(self.window);
        }

        EVENTS.with(|events| {
            events
                .borrow_mut()
                .retain(|(window, _)| *window != self.window)
        });
    }
}
