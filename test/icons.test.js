import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { access, readFile } from "node:fs/promises";

const url = (path) => new URL("../" + path, import.meta.url);
const read = (path) => readFile(url(path), "utf8");

const window = {};
vm.runInNewContext(await read("public/icons.js"), { window });
const icons = window.NutcIcons;

test("every icon a page asks for is in the shared set", async () => {
  const pages = [
    "public/index.html", "public/server-login.html", "public/launch.html", "public/exam-paper.html",
    "public/app.js", "public/dashboard-cards.js", "public/server-login.js", "public/launch.js",
    "public/ais.js", "public/library.js", "public/tronclass.js", "demo/index.html", "demo/app.js",
  ];
  let seen = 0;
  for (const page of pages) {
    const source = await read(page);
    assert.doesNotMatch(source, /lucide/i, `${page} still uses the old icons`);
    const names = [
      ...source.matchAll(/data-icon="([^"$]+)"/g),
      ...source.matchAll(/data-icon", "([^"]+)"/g),
      ...source.matchAll(/\b(?:icon|svg|NutcIcons\.create)\("([a-z][a-z0-9-]*)"/g),
      ...source.matchAll(/\b(?:icon|iconName|trailingIcon): "([a-z][a-z0-9-]*)"/g),
    ];
    for (const [, name] of names) {
      seen += 1;
      assert.ok(icons.has(name), `${page}: no icon named ${name}`);
    }
  }
  assert.ok(seen > 150);
});

test("icons take their colour from the text around them", () => {
  for (const name of icons.names) {
    const markup = icons.markup(name);
    assert.match(markup, /currentColor/);
    assert.doesNotMatch(markup, /#[0-9a-f]{3,6}|undefined|NaN/i, name);
  }
});

test("every page has the favicon, and the files exist", async () => {
  for (const page of ["index", "ais", "library", "tronclass", "server-login", "access-login", "launch"]) {
    const html = await read(`public/${page}.html`);
    assert.match(html, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml" \/>/, page);
    assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png" \/>/, page);
  }
  for (const file of ["favicon.svg", "favicon.ico", "apple-touch-icon.png"]) await access(url("public/" + file));
  assert.doesNotMatch(await read("server.js"), /"\/favicon\.ico"/);
});
