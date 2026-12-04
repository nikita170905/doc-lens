// Cloudflare Turnstile (free bot check). Renders only when a session is needed.
let loading;
function loadScript() {
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error("Couldn't load the verification check."));
      document.head.append(s);
    });
  }
  return loading;
}

export function makeChallenge(siteKey, container) {
  return async function getToken() {
    if (!siteKey) throw new Error("Verification isn't configured for this site.");
    await loadScript();
    return new Promise((resolve, reject) => {
      const id = window.turnstile.render(container, {
        sitekey: siteKey,
        appearance: "interaction-only",
        callback: (t) => { window.turnstile.remove(id); resolve(t); },
        "error-callback": () => { window.turnstile.remove(id); reject(new Error("Verification failed. Reload the page and try again.")); },
      });
    });
  };
}
