// Helpers shared by the AIS, Library and TronClass hub pages. A classic script,
// loaded before each hub (and imported by the demo entries), so it must not
// depend on page or demo state while loading.
(() => {
  "use strict";

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        if (value == null || value === false) continue;
        if (key === "class") el.className = value;
        else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
        else if (key === "html") el.innerHTML = value;
        else el.setAttribute(key, value === true ? "" : value);
      }
    }
    for (const child of children.flat(Infinity)) {
      if (child == null || child === false) continue;
      el.append(child instanceof Node ? child : String(child));
    }
    return el;
  }

  // An icon from the shared set (icons.js), sized by the hubs' `.i` rule.
  const icon = (name, className = "i") => window.NutcIcons.create(name, className);

  // Keeps plain left clicks on this hub's own links inside the page.
  function interceptInternalLinks(matchRoute, navigate) {
    document.addEventListener("click", (event) => {
      const link = event.target.closest("a[href]");
      if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (link.target === "_blank" || link.hasAttribute("download")) return;
      if (link.target && link.target !== "_self") return;
      const url = new URL(link.href, location.origin);
      if (url.origin !== location.origin || !matchRoute(url)) return;
      event.preventDefault();
      navigate(url.href);
    });
  }

  // A failed portal API response as an Error carrying what the error views need
  // to offer a login, attach to a running one, or wait for a busy profile.
  function responseError(status, body, fallbackMessage) {
    const error = new Error(body?.error || fallbackMessage);
    error.status = status;
    error.code = body?.code || "";
    error.retryAfterMs = body?.retryAfterMs;
    error.busyReason = body?.busyReason || "";
    error.loginBridge = body?.loginBridge || null;
    return error;
  }

  window.NutcHub = { h, icon, interceptInternalLinks, responseError };
})();
