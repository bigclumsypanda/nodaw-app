// The feature API needs WebKitGTK 2.42+ and is missing from the webkit2gtk crate, so symbols are looked up at run time.

use std::ffi::{c_char, c_int, c_void, CStr};

use webkit2gtk::glib::object::ObjectType;
use webkit2gtk::WebViewExt;

const FEATURE: &CStr = c"PreferPageRenderingUpdatesNear60FPS";

type AllFeatures = unsafe extern "C" fn() -> *mut c_void;
type ListLength = unsafe extern "C" fn(*mut c_void) -> usize;
type ListGet = unsafe extern "C" fn(*mut c_void, usize) -> *mut c_void;
type ListUnref = unsafe extern "C" fn(*mut c_void);
type Identifier = unsafe extern "C" fn(*mut c_void) -> *const c_char;
type SetEnabled = unsafe extern "C" fn(*mut c_void, *mut c_void, c_int);

pub fn follow_display_rate<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    let result = window.with_webview(|webview| {
        let Some(settings) = webview.inner().settings() else {
            return;
        };

        // SAFETY: the settings object lives as long as the webview, on whose
        // (main) thread this closure runs; the feature list is released here.
        if !unsafe { disable(settings.as_ptr().cast()) } {
            eprintln!("[nodaw] this WebKitGTK cannot render above 60 fps (no {FEATURE:?} feature)");
        }
    });

    if let Err(error) = result {
        eprintln!("[nodaw] cannot reach the webview to lift its 60 fps pacing: {error}");
    }
}

unsafe fn disable(settings: *mut c_void) -> bool {
    let (Some(all), Some(length), Some(get), Some(unref), Some(identifier), Some(set)) = (
        symbol::<AllFeatures>(c"webkit_settings_get_all_features"),
        symbol::<ListLength>(c"webkit_feature_list_get_length"),
        symbol::<ListGet>(c"webkit_feature_list_get"),
        symbol::<ListUnref>(c"webkit_feature_list_unref"),
        symbol::<Identifier>(c"webkit_feature_get_identifier"),
        symbol::<SetEnabled>(c"webkit_settings_set_feature_enabled"),
    ) else {
        return false;
    };

    let list = all();

    if list.is_null() {
        return false;
    }

    let mut found = false;

    for index in 0..length(list) {
        let feature = get(list, index);
        let name = identifier(feature);

        if !name.is_null() && CStr::from_ptr(name) == FEATURE {
            set(settings, feature, 0);
            found = true;
            break;
        }
    }

    unref(list);
    found
}

unsafe fn symbol<T: Copy>(name: &CStr) -> Option<T> {
    let address = libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr());

    if address.is_null() {
        return None;
    }

    debug_assert_eq!(size_of::<T>(), size_of::<*mut c_void>());
    // SAFETY: `T` is the extern "C" fn type the WebKitGTK header declares for `name`.
    Some(std::mem::transmute_copy::<*mut c_void, T>(&address))
}
