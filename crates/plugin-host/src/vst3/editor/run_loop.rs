use std::time::{Duration, Instant};

use vst3::Steinberg::Linux::{
    FileDescriptor, IEventHandler, IEventHandlerTrait, IRunLoopTrait, ITimerHandler,
    ITimerHandlerTrait, TimerInterval,
};
use vst3::Steinberg::{kInvalidArgument, kResultTrue, tresult};
use vst3::{ComPtr, ComRef, ComWrapper};

use super::embedded::Frame;

#[derive(Default)]
pub struct RunLoop {
    handlers: Vec<(ComPtr<IEventHandler>, FileDescriptor)>,
    timers: Vec<(ComPtr<ITimerHandler>, Duration, Instant)>,
}

impl IRunLoopTrait for Frame {
    unsafe fn registerEventHandler(
        &self,
        handler: *mut IEventHandler,
        fd: FileDescriptor,
    ) -> tresult {
        let Some(handler) = ComRef::from_raw(handler) else {
            return kInvalidArgument;
        };

        self.run_loop
            .borrow_mut()
            .handlers
            .push((handler.to_com_ptr(), fd));

        kResultTrue
    }

    unsafe fn unregisterEventHandler(&self, handler: *mut IEventHandler) -> tresult {
        self.run_loop
            .borrow_mut()
            .handlers
            .retain(|(known, _)| known.as_ptr() != handler);

        kResultTrue
    }

    unsafe fn registerTimer(
        &self,
        handler: *mut ITimerHandler,
        milliseconds: TimerInterval,
    ) -> tresult {
        let Some(handler) = ComRef::from_raw(handler) else {
            return kInvalidArgument;
        };
        let interval = Duration::from_millis(milliseconds.clamp(1, 60_000));

        self.run_loop.borrow_mut().timers.push((
            handler.to_com_ptr(),
            interval,
            Instant::now() + interval,
        ));

        kResultTrue
    }

    unsafe fn unregisterTimer(&self, handler: *mut ITimerHandler) -> tresult {
        self.run_loop
            .borrow_mut()
            .timers
            .retain(|(known, _, _)| known.as_ptr() != handler);

        kResultTrue
    }
}

pub fn serve(frame: &ComWrapper<Frame>) {
    use rustix::event::{poll, PollFd, PollFlags};
    use std::os::fd::BorrowedFd;

    let (handlers, timers) = {
        let mut run_loop = frame.run_loop.borrow_mut();
        let now = Instant::now();
        let due: Vec<ComPtr<ITimerHandler>> = run_loop
            .timers
            .iter_mut()
            .filter(|(_, _, next)| *next <= now)
            .map(|(handler, interval, next)| {
                *next = now + *interval;
                handler.clone()
            })
            .collect();

        (run_loop.handlers.clone(), due)
    };

    if !handlers.is_empty() {
        // SAFETY: a registered descriptor stays open until it is unregistered.
        let mut polled: Vec<PollFd> = handlers
            .iter()
            .map(|(_, fd)| {
                PollFd::from_borrowed_fd(unsafe { BorrowedFd::borrow_raw(*fd) }, PollFlags::IN)
            })
            .collect();

        if poll(&mut polled, Some(&rustix::time::Timespec::default())).unwrap_or(0) > 0 {
            let ready: Vec<usize> = polled
                .iter()
                .enumerate()
                .filter(|(_, entry)| !entry.revents().is_empty())
                .map(|(index, _)| index)
                .collect();

            for index in ready {
                let (handler, fd) = &handlers[index];

                // SAFETY: a main-thread callback the plugin registered.
                unsafe {
                    handler.onFDIsSet(*fd);
                }
            }
        }
    }

    for timer in timers {
        // SAFETY: as above.
        unsafe {
            timer.onTimer();
        }
    }
}
