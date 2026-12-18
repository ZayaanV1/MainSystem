// The desktop shell is a window onto the deployed site, not a bundled copy:
// same origin as the web app, so auth, edge-function CORS and the service
// worker need no changes, and every push to main reaches the Mac too.
use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::{Manager, Url, WebviewUrl};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;

const APP_URL: &str = "https://main-system-beta.vercel.app";

/// The app's own pages stay in the window; anything else is a link out.
fn is_app(url: &Url) -> bool {
    url.origin() == Url::parse(APP_URL).unwrap().origin()
}

/// Where a knot:// sign-in return sends the window: the app, carrying the
/// session (or the error) in the fragment, which the page reads at start
/// exactly as it reads an email link. `?signin` makes it a real load rather
/// than a hash change the page would not notice. Anything else is ignored.
// shortcut: implicit-flow tokens ride the knot:// link, so another app that claims the scheme could read them; move to PKCE with the exchange in the page if that matters.
fn sign_in_target(link: &Url) -> Option<String> {
    if link.scheme() != "knot" || link.host_str() != Some("auth") {
        return None;
    }
    let carried = link.fragment().or(link.query())?;
    Some(format!("{APP_URL}/?signin#{carried}"))
}

fn open_sign_in(app: &tauri::AppHandle, links: &[Url]) {
    let Some(w) = app.get_webview_window("main") else { return };
    for link in links {
        if let Some(target) = sign_in_target(link).and_then(|t| t.parse().ok()) {
            let _ = w.navigate(target);
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
    }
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
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let nav = app.handle().clone();
            let popup = app.handle().clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(APP_URL.parse()?))
                .title("Knott")
                // Tells the page it is in the shell, so Google returns to knot:// rather than the site.
                .initialization_script("window.__KNOT_DESKTOP__ = true;")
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

            // A link that launched the app, then any that arrive while it runs.
            if let Ok(Some(links)) = app.deep_link().get_current() {
                open_sign_in(app.handle(), &links);
            }
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| open_sign_in(&handle, &event.urls()));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Knott");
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

    #[test]
    fn a_sign_in_link_returns_to_the_app_with_its_fragment() {
        let ok = Url::parse("knot://auth#access_token=a&refresh_token=b").unwrap();
        assert_eq!(
            sign_in_target(&ok).as_deref(),
            Some("https://main-system-beta.vercel.app/?signin#access_token=a&refresh_token=b")
        );
        let err = Url::parse("knot://auth?error=access_denied&error_description=x").unwrap();
        assert!(sign_in_target(&err).unwrap().ends_with("#error=access_denied&error_description=x"));
        assert!(sign_in_target(&Url::parse("knot://other#access_token=a").unwrap()).is_none());
        assert!(sign_in_target(&Url::parse("https://evil.test/#access_token=a").unwrap()).is_none());
        assert!(sign_in_target(&Url::parse("knot://auth").unwrap()).is_none());
    }
}
