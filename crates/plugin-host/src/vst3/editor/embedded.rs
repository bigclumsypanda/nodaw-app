use std::cell::Cell;
use std::rc::Rc;

#[cfg(windows)]
use vst3::Steinberg::kPlatformTypeHWND as PLATFORM;
#[cfg(target_os = "macos")]
use vst3::Steinberg::kPlatformTypeNSView as PLATFORM;
#[cfg(target_os = "linux")]
use vst3::Steinberg::kPlatformTypeX11EmbedWindowID as PLATFORM;
use vst3::Steinberg::Vst::{IEditController, IEditControllerTrait};
use vst3::Steinberg::{
    kInvalidArgument, kResultOk, kResultTrue, tresult, IPlugFrame, IPlugFrameTrait, IPlugView,
    IPlugViewTrait, ViewRect,
};
use vst3::{Class, ComPtr, ComRef, ComWrapper};

use super::{Editor, EditorEvent};
use crate::window::{HostWindow, WindowEvent, WindowSize};

const DEFAULT_SIZE: WindowSize = WindowSize {
    width: 800,
    height: 600,
};

pub struct Attached {
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    frame: ComWrapper<Frame>,
    window: Rc<HostWindow>,
}

pub(super) struct Frame {
    window: Rc<HostWindow>,
    resizing: Cell<bool>,
    #[cfg(target_os = "linux")]
    pub(super) run_loop: std::cell::RefCell<super::run_loop::RunLoop>,
}

#[cfg(target_os = "linux")]
impl Class for Frame {
    type Interfaces = (IPlugFrame, vst3::Steinberg::Linux::IRunLoop);
}

#[cfg(not(target_os = "linux"))]
impl Class for Frame {
    type Interfaces = (IPlugFrame,);
}

impl IPlugFrameTrait for Frame {
    unsafe fn resizeView(&self, view: *mut IPlugView, size: *mut ViewRect) -> tresult {
        let (Some(view), Some(rect)) = (ComRef::from_raw(view), size.as_mut()) else {
            return kInvalidArgument;
        };

        if self.resizing.replace(true) {
            return kResultTrue;
        }

        self.window.resize(size_of(rect));

        let mut current: ViewRect = std::mem::zeroed();

        if !cfg!(windows)
            || view.getSize(&mut current) != kResultOk
            || size_of(&current) != size_of(rect)
        {
            view.onSize(rect);
        }

        self.resizing.set(false);

        kResultTrue
    }
}

fn size_of(rect: &ViewRect) -> WindowSize {
    WindowSize {
        width: (rect.right - rect.left).max(1) as u32,
        height: (rect.bottom - rect.top).max(1) as u32,
    }
}

fn rect_of(size: WindowSize) -> ViewRect {
    ViewRect {
        left: 0,
        top: 0,
        right: size.width as i32,
        bottom: size.height as i32,
    }
}

pub fn open(controller: &ComPtr<IEditController>, title: &str) -> Result<Editor, String> {
    // SAFETY: main-thread calls in the SDK host's order: create the view,
    // read its size, give it a frame, attach it to a parent window.
    unsafe {
        let view = ComPtr::from_raw(controller.createView(c"editor".as_ptr()))
            .ok_or("the plugin has no editor; use its parameters in the Sound drawer")?;

        if view.isPlatformTypeSupported(PLATFORM) != kResultTrue {
            return Err(
                "the plugin's editor needs a window system NoDAW does not offer here".into(),
            );
        }

        let mut rect: ViewRect = std::mem::zeroed();
        let size = if view.getSize(&mut rect) == kResultOk {
            size_of(&rect)
        } else {
            DEFAULT_SIZE
        };
        let resizable = view.canResize() == kResultTrue;
        let window = Rc::new(HostWindow::create(title, size, resizable)?);
        let frame = ComWrapper::new(Frame {
            window: window.clone(),
            resizing: Cell::new(false),
            #[cfg(target_os = "linux")]
            run_loop: Default::default(),
        });
        let frame_pointer = frame.to_com_ptr::<IPlugFrame>().ok_or("frame")?;

        view.setFrame(frame_pointer.as_ptr());

        #[cfg(target_os = "linux")]
        let parent = window.id() as usize as *mut std::ffi::c_void;
        #[cfg(windows)]
        let parent = window.hwnd();
        #[cfg(target_os = "macos")]
        let parent = window.view()?;

        if view.attached(parent, PLATFORM) != kResultOk {
            view.setFrame(std::ptr::null_mut());

            return Err("the plugin could not show its editor".into());
        }

        Ok(Editor {
            view,
            attached: Attached { frame, window },
        })
    }
}

#[cfg(windows)]
pub fn warm_up(controller: &ComPtr<IEditController>, settle: std::time::Duration) {
    unsafe {
        let Some(view) = ComPtr::from_raw(controller.createView(c"editor".as_ptr())) else {
            return;
        };

        if view.isPlatformTypeSupported(PLATFORM) != kResultTrue {
            return;
        }

        let mut rect: ViewRect = std::mem::zeroed();
        let size = if view.getSize(&mut rect) == kResultOk {
            size_of(&rect)
        } else {
            DEFAULT_SIZE
        };
        let Ok(window) = HostWindow::create_hidden(size) else {
            return;
        };
        let window = Rc::new(window);
        let frame = ComWrapper::new(Frame {
            window: window.clone(),
            resizing: Cell::new(false),
        });
        let Some(frame_pointer) = frame.to_com_ptr::<IPlugFrame>() else {
            return;
        };

        view.setFrame(frame_pointer.as_ptr());

        if view.attached(window.hwnd(), PLATFORM) == kResultOk {
            let until = std::time::Instant::now() + settle;

            while std::time::Instant::now() < until {
                crate::window::pump();
                std::thread::sleep(std::time::Duration::from_millis(5));
            }

            view.removed();
        }

        view.setFrame(std::ptr::null_mut());
    }
}

pub fn close(editor: Editor) {
    // SAFETY: detach before the window and the frame go.
    unsafe {
        editor.view.removed();
        editor.view.setFrame(std::ptr::null_mut());
    }

    drop(editor);
}

pub fn service(editor: &mut Editor) -> EditorEvent {
    for event in editor.attached.window.poll() {
        match event {
            WindowEvent::Closed => return EditorEvent::Closed,
            WindowEvent::Resized(size) => resized(editor, size),
        }
    }

    #[cfg(target_os = "linux")]
    super::run_loop::serve(&editor.attached.frame);

    EditorEvent::Open
}

fn resized(editor: &Editor, size: WindowSize) {
    let mut rect = rect_of(size);

    // SAFETY: main-thread calls on the attached view.
    unsafe {
        if editor.view.canResize() != kResultTrue {
            return;
        }

        editor.view.checkSizeConstraint(&mut rect);
        editor.view.onSize(&mut rect);
    }

    let adjusted = size_of(&rect);

    if adjusted != size {
        editor.attached.window.resize(adjusted);
    }
}
