import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

async function loadHubCore() {
  const listeners = {};
  const window = {};
  vm.runInNewContext(await read("public/hub-core.js"), {
    window,
    URL,
    location: { origin: "https://portal.test" },
    document: { addEventListener: (type, fn) => { listeners[type] = fn; } },
  });
  return { hub: window.NutcHub, listeners };
}

test("every hub page and demo entry loads the shared helpers first", async () => {
  for (const hub of ["ais", "library", "tronclass"]) {
    const html = await read(`public/${hub}.html`);
    const entry = await read(`demo/${hub}-entry.js`);
    const page = await read(`public/${hub}.js`);
    const core = html.indexOf('src="/hub-core.js"');
    assert.ok(core > 0 && core < html.indexOf(`src="/${hub}.js"`));
    const demoCore = entry.indexOf("../public/hub-core.js");
    assert.ok(demoCore > 0 && demoCore < entry.indexOf(`../public/${hub}.js`));
    const icons = html.indexOf('src="/icons.js"');
    assert.ok(icons > 0 && icons < core);
    const demoIcons = entry.indexOf("../public/icons.js");
    assert.ok(demoIcons > 0 && demoIcons < demoCore);
    assert.match(page, /const \{ icon \} = NutcHub;/);
    assert.doesNotMatch(page, /const ICONS = \{/);
  }
});

test("API failures keep the fields the error views act on", async () => {
  const { hub } = await loadHubCore();
  const busy = hub.responseError(409, {
    error: "busy", code: "EPORTAL_PROFILE_BUSY", retryAfterMs: 3000,
    busyReason: "login-bridge", loginBridge: { active: true },
  }, "HTTP 409");
  assert.equal(busy.message, "busy");
  assert.equal(busy.status, 409);
  assert.equal(busy.code, "EPORTAL_PROFILE_BUSY");
  assert.equal(busy.retryAfterMs, 3000);
  assert.equal(busy.busyReason, "login-bridge");
  assert.equal(busy.loginBridge.active, true);
  assert.equal(hub.responseError(502, null, "HTTP 502").message, "HTTP 502");
});

test("only plain clicks on the hub's own links are handled in the page", async () => {
  const { hub, listeners } = await loadHubCore();
  const visited = [];
  hub.interceptInternalLinks((url) => url.pathname.startsWith("/ais"), (href) => visited.push(href));
  const click = (href, { link = {}, ...event } = {}) => {
    let prevented = false;
    const anchor = { href, target: "", hasAttribute: () => false, ...link };
    listeners.click({
      button: 0,
      target: { closest: () => anchor },
      preventDefault: () => { prevented = true; },
      ...event,
    });
    return prevented;
  };

  assert.equal(click("https://portal.test/ais/grades"), true);
  assert.deepEqual(visited, ["https://portal.test/ais/grades"]);
  assert.equal(click("https://portal.test/library"), false);
  assert.equal(click("https://other.test/ais"), false);
  assert.equal(click("https://portal.test/ais", { ctrlKey: true }), false);
  assert.equal(click("https://portal.test/ais", { link: { target: "_blank" } }), false);
  assert.equal(click("https://portal.test/ais", { link: { hasAttribute: () => true } }), false);
  assert.equal(visited.length, 1);
});
