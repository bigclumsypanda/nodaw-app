use crate::diagnostics::{DiagnosticKind, Diagnostics};
use crate::engine::graph::EngineInner;

pub(crate) fn report(inner: &EngineInner, diagnostics: &mut Diagnostics) {
    for (index, track) in inner.tracks.iter().enumerate() {
        if track.instrument.substitutes_for().is_some() {
            diagnostics.push(
                inner.frame,
                DiagnosticKind::InstrumentSubstituted,
                Some(index as u16),
            );
        }
    }

    let tracks = inner.tracks.iter().enumerate().flat_map(|(index, track)| {
        track
            .inserts
            .iter()
            .map(move |insert| (Some(index as u16), insert))
    });
    let buses = inner
        .buses
        .iter()
        .flat_map(|bus| bus.inserts.iter().map(|insert| (None, insert)));
    let master = inner.master.inserts.iter().map(|insert| (None, insert));

    for (track, insert) in tracks.chain(buses).chain(master) {
        if insert.effect.substitutes_for().is_some() {
            diagnostics.push(inner.frame, DiagnosticKind::EffectSubstituted, track);
        }
    }
}
