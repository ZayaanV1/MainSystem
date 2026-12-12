// The desktop shell is a window onto the deployed site, not a bundled copy:
// same origin as the web app, so auth, edge-function CORS and the service
// worker need no changes, and every push to main reaches the Mac too.
use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::{Manager, Url, WebviewUrl};
use tauri_plugin_opener::OpenerExt;

const APP_URL: &str = "https://main-system-beta.vercel.app";

/// The app's own pages stay in the window; anything else is a link out.
fn is_app(url: &Url) -> bool {
    url.origin() == Url::parse(APP_URL).unwrap().origin()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let nav = app.handle().clone();
            let popup = app.handle().clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(APP_URL.parse()?))
                .title("Planner")
                .inner_size(1280.0, 820.0)
                .min_inner_size(420.0, 560.0)
                .on_navigation(move |url| {
                    if is_app(url) || url.scheme() == "about" {
                        return true;
                    }
                    let _ = nav.opener().open_url(url.as_str(), None::<&str>);
                    false
                })
                .on_new_window(move |url, _features| {
                    // target=_blank and window.open: hand to the default browser.
                    let _ = popup.opener().open_url(url.as_str(), None::<&str>);
                    NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Planner");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_app_origin_stays_in_the_window() {
        assert!(is_app(&Url::parse("https://main-system-beta.vercel.app/settings").unwrap()));
        assert!(!is_app(&Url::parse("https://accounts.google.com/o/oauth2").unwrap()));
        assert!(!is_app(&Url::parse("http://main-system-beta.vercel.app/").unwrap()));
    }
}
