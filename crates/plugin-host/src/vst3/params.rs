use std::cell::{Cell, UnsafeCell};

use vst3::Steinberg::Vst::{
    Event, IEventList, IEventListTrait, IParamValueQueue, IParamValueQueueTrait, IParameterChanges,
    IParameterChangesTrait, ParamID,
};
use vst3::Steinberg::{int32, kInvalidArgument, kResultFalse, kResultOk, tresult};
use vst3::{Class, ComRef, ComWrapper};

const QUEUES: usize = 1_024;
const POINTS: usize = 64;

pub struct ParamQueue {
    id: Cell<ParamID>,
    points: UnsafeCell<Vec<(int32, f64)>>,
}

impl Class for ParamQueue {
    type Interfaces = (IParamValueQueue,);
}

impl ParamQueue {
    #[allow(clippy::mut_from_ref)]
    fn points(&self) -> &mut Vec<(int32, f64)> {
        // SAFETY: only the audio thread touches the queue, one call at a time.
        unsafe { &mut *self.points.get() }
    }

    fn add(&self, offset: int32, value: f64) -> int32 {
        let points = self.points();

        if let Some(last) = points.last_mut() {
            if last.0 >= offset {
                *last = (last.0, value);

                return points.len() as int32 - 1;
            }
        }

        if points.len() == POINTS {
            let last = points.len() - 1;

            points[last] = (offset, value);

            return last as int32;
        }

        points.push((offset, value));

        points.len() as int32 - 1
    }
}

impl IParamValueQueueTrait for ParamQueue {
    unsafe fn getParameterId(&self) -> ParamID {
        self.id.get()
    }

    unsafe fn getPointCount(&self) -> int32 {
        self.points().len() as int32
    }

    unsafe fn getPoint(&self, index: int32, sample_offset: *mut int32, value: *mut f64) -> tresult {
        let Some(point) = usize::try_from(index)
            .ok()
            .and_then(|index| self.points().get(index).copied())
        else {
            return kInvalidArgument;
        };

        if let Some(offset) = sample_offset.as_mut() {
            *offset = point.0;
        }

        if let Some(value) = value.as_mut() {
            *value = point.1;
        }

        kResultOk
    }

    unsafe fn addPoint(&self, sample_offset: int32, value: f64, index: *mut int32) -> tresult {
        let added = self.add(sample_offset.max(0), value);

        if let Some(index) = index.as_mut() {
            *index = added;
        }

        kResultOk
    }
}

pub struct ParamChanges {
    queues: Vec<ComWrapper<ParamQueue>>,
    used: Cell<usize>,
}

impl Class for ParamChanges {
    type Interfaces = (IParameterChanges,);
}

impl ParamChanges {
    pub fn new() -> ComWrapper<Self> {
        ComWrapper::new(Self {
            queues: (0..QUEUES)
                .map(|_| {
                    ComWrapper::new(ParamQueue {
                        id: Cell::new(0),
                        points: UnsafeCell::new(Vec::with_capacity(POINTS)),
                    })
                })
                .collect(),
            used: Cell::new(0),
        })
    }

    pub fn clear(&self) {
        for queue in &self.queues[..self.used.get()] {
            queue.points().clear();
        }

        self.used.set(0);
    }

    pub fn push(&self, id: ParamID, offset: int32, value: f64) -> bool {
        match self.queue(id) {
            Some(index) => {
                self.queues[index].add(offset, value);

                true
            }
            None => false,
        }
    }

    pub fn last_values(&self) -> impl Iterator<Item = (ParamID, f64)> + '_ {
        self.queues[..self.used.get()]
            .iter()
            .filter_map(|queue| queue.points().last().map(|point| (queue.id.get(), point.1)))
    }

    fn queue(&self, id: ParamID) -> Option<usize> {
        let used = self.used.get();

        if let Some(index) = self.queues[..used]
            .iter()
            .position(|queue| queue.id.get() == id)
        {
            return Some(index);
        }

        if used == QUEUES {
            return None;
        }

        self.queues[used].id.set(id);
        self.queues[used].points().clear();
        self.used.set(used + 1);

        Some(used)
    }
}

impl IParameterChangesTrait for ParamChanges {
    unsafe fn getParameterCount(&self) -> int32 {
        self.used.get() as int32
    }

    unsafe fn getParameterData(&self, index: int32) -> *mut IParamValueQueue {
        usize::try_from(index)
            .ok()
            .filter(|index| *index < self.used.get())
            .and_then(|index| self.queues[index].as_com_ref::<IParamValueQueue>())
            .map_or(std::ptr::null_mut(), |queue: ComRef<IParamValueQueue>| {
                queue.as_ptr()
            })
    }

    unsafe fn addParameterData(
        &self,
        id: *const ParamID,
        index: *mut int32,
    ) -> *mut IParamValueQueue {
        let Some(id) = id.as_ref() else {
            return std::ptr::null_mut();
        };
        let Some(found) = self.queue(*id) else {
            return std::ptr::null_mut();
        };

        if let Some(index) = index.as_mut() {
            *index = found as int32;
        }

        self.queues[found]
            .as_com_ref::<IParamValueQueue>()
            .map_or(std::ptr::null_mut(), |queue| queue.as_ptr())
    }
}

pub struct EventList {
    events: UnsafeCell<Vec<Event>>,
    capacity: usize,
}

impl Class for EventList {
    type Interfaces = (IEventList,);
}

impl EventList {
    pub fn new(capacity: usize) -> ComWrapper<Self> {
        ComWrapper::new(Self {
            events: UnsafeCell::new(Vec::with_capacity(capacity)),
            capacity,
        })
    }

    #[allow(clippy::mut_from_ref)]
    fn events(&self) -> &mut Vec<Event> {
        // SAFETY: only the audio thread touches the list, one call at a time.
        unsafe { &mut *self.events.get() }
    }

    pub fn clear(&self) {
        self.events().clear();
    }

    pub fn push(&self, event: Event) -> bool {
        let events = self.events();

        if events.len() == self.capacity {
            return false;
        }

        events.push(event);

        true
    }
}

impl IEventListTrait for EventList {
    unsafe fn getEventCount(&self) -> int32 {
        self.events().len() as int32
    }

    unsafe fn getEvent(&self, index: int32, event: *mut Event) -> tresult {
        let Some(found) = usize::try_from(index)
            .ok()
            .and_then(|index| self.events().get(index).copied())
        else {
            return kInvalidArgument;
        };
        let Some(event) = event.as_mut() else {
            return kInvalidArgument;
        };

        *event = found;

        kResultOk
    }

    unsafe fn addEvent(&self, event: *mut Event) -> tresult {
        match event.as_ref() {
            Some(event) if self.push(*event) => kResultOk,
            _ => kResultFalse,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_block_keeps_ordered_points_per_parameter_and_clears_without_losing_room() {
        let changes = ParamChanges::new();

        assert!(changes.push(7, 0, 0.25));
        assert!(changes.push(7, 32, 0.5));
        assert!(changes.push(9, 0, 1.0));
        assert!(changes.push(7, 16, 0.75));

        let values: Vec<(ParamID, f64)> = changes.last_values().collect();

        assert_eq!(values, vec![(7, 0.75), (9, 1.0)]);

        changes.clear();

        assert_eq!(changes.last_values().count(), 0);
        assert!((0..QUEUES as u32).all(|id| changes.push(id, 0, 0.0)));
        assert!(!changes.push(QUEUES as u32, 0, 0.0));
    }
}
