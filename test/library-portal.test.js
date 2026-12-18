import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// Isolate library session/cache files from live `data/` and never launch
// real Chromium against `.eportal-profile/` when tests run on a server checkout.
const TEST_LIBRARY_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "nutc-lib-test-"));
process.env.LIBRARY_DATA_DIR = TEST_LIBRARY_DATA_DIR;

const {
  __setHandoffProviderForTests,
  addOpacMyListItem,
  clearLibrarySession,
  fetchBookEnrichment,
  fetchLibraryCover,
  getLibraryCatalogAvailability,
  getLibraryCatalogItem,
  getLibraryCatalogMarc,
  getOpacHoldPreview,
  getOpacMyLists,
  handleLibraryRequest,
  isAllowedCoverUrl,
  keepLibrarySessionAlive,
  loginOpacPatron,
  placeOpacHold,
  prefetchCatalogCovers,
  searchLibraryCatalog,
  warmLibraryWorkspace,
} = await import("../src/library-portal.js");
import { MODULES, moduleById, publicModules } from "../src/eportal.js";
import { DashboardPreferenceStore } from "../src/dashboard-preferences.js";

__setHandoffProviderForTests(async () => {
  const err = new Error("Server ePortal 登入工作階段已過期，請重新登入。");
  err.code = "EPORTAL_LOGIN_REQUIRED";
  err.statusCode = 401;
  throw err;
});

test.after(() => {
  __setHandoffProviderForTests(null);
  rmSync(TEST_LIBRARY_DATA_DIR, { recursive: true, force: true });
});

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

function makeMockRes() {
  return {
    statusCode: 0,
    headers: {},
    body: null,
    writeHead(status, headers = {}) {
      this.statusCode = status;
      this.headers = Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
      );
    },
    end(payload = "") {
      this.body = payload;
    },
  };
}

function makeHandlers() {
  return {
    sendJson(res, status, data) {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    },
    sendError(res, status, message, code) {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: message, code }));
    },
    async readJsonBody(req) {
      return req._body ?? {};
    },
  };
}

test("isAllowedCoverUrl permits only safe HTTPS cover CDN/catalog hosts", () => {
  assert.equal(isAllowedCoverUrl("https://cdnec.sanmin.com.tw/cover.jpg"), true);
  assert.equal(isAllowedCoverUrl("https://ntit.ent.sirsidynix.net/img/a.png"), true);
  assert.equal(isAllowedCoverUrl("https://cover.openbd.jp/9784846021177.jpg"), true);
  assert.equal(isAllowedCoverUrl("http://cdnec.sanmin.com.tw/cover.jpg"), false);
  assert.equal(isAllowedCoverUrl("https://127.0.0.1/secret.png"), false);
  assert.equal(isAllowedCoverUrl("https://169.254.169.254/latest/meta-data"), false);
  assert.equal(isAllowedCoverUrl("https://evil.example.com/a.jpg"), false);
  assert.equal(isAllowedCoverUrl("not-a-url"), false);
});

test("handleLibraryRequest dispatches overview, catalog, renew, databases, rooms, cover, download, and open routes", async () => {
  const handlers = makeHandlers();
  const seen = [];

  const deps = {
    overviewFn: async ({ force }) => {
      seen.push(["overview", force]);
      return { summary: { checkoutsCount: 1 } };
    },
    searchCatalogFn: async (opts) => {
      seen.push(["search", opts]);
      return { items: [] };
    },
    catalogAvailabilityFn: async (ids) => {
      seen.push(["availability", ids]);
      return { items: { 226822: { availableCount: 1, totalCount: 2, holdsCount: 0, holdable: true } } };
    },
    catalogItemFn: async (path) => ({ title: "Demo Book", detailPath: path }),
    renewFn: async (itemIds) => ({ message: `Renewed ${itemIds.length}`, results: [] }),
    databasesFn: async (opts) => ({ count: 0, items: [], opts }),
    availabilityFn: async (opts) => ({ year: Number(opts.year) || 2026, month: 11, days: [] }),
    bookCarrelFn: async (payload) => ({ message: `Booked room ${payload.room}` }),
    cancelCarrelFn: async (targetId) => ({ cancelled: true, targetId }),
    coverFn: async () => ({
      contentType: "image/jpeg",
      buffer: Buffer.from([1, 2, 3]),
    }),
    downloadFn: async (fid) => ({
      contentType: "application/octet-stream",
      filename: `EndNote_${fid}.exe`,
      buffer: Buffer.from("EXE"),
    }),
    openTargetFn: async (key) => `https://library.nutc.edu.tw/sso/target/${key}`,
  };

  // Unmatched path returns false
  {
    const res = makeMockRes();
    const handled = await handleLibraryRequest(
      { method: "GET" },
      res,
      new URL("http://localhost/api/ais/overview"),
      handlers,
      deps,
    );
    assert.equal(handled, false);
  }

  // GET /api/library/overview?refresh=1
  {
    const res = makeMockRes();
    assert.equal(
      await handleLibraryRequest(
        { method: "GET" },
        res,
        new URL("http://localhost/api/library/overview?refresh=1"),
        handlers,
        deps,
      ),
      true,
    );
    assert.equal(res.statusCode, 200);
    assert.deepEqual(seen[0], ["overview", true]);
  }

  // GET /api/library/catalog/search (empty browse-all + sort + repeated tags)
  {
    const res = makeMockRes();
    await handleLibraryRequest(
      { method: "GET" },
      res,
      new URL(
        "http://localhost/api/library/catalog/search?q=&field=ALL&scope=SM&sort=PD&tag=" +
          encodeURIComponent("LANGUAGE\t語言\tCHI\t中文") +
          "&tag=" +
          encodeURIComponent("PUBDATE\t出版日期\t2025\t2025") +
          "&page=2",
      ),
      handlers,
      deps,
    );
    assert.equal(res.statusCode, 200);
    assert.deepEqual(seen[1], [
      "search",
      {
        q: "",
        field: "ALL",
        scope: "SM",
        preset: "",
        sort: "PD",
        tags: ["LANGUAGE\t語言\tCHI\t中文", "PUBDATE\t出版日期\t2025\t2025"],
        page: "2",
      },
    ]);
  }

  // POST /api/library/opac/renew + /api/library/rooms/carrel/book + /cancel
  for (const [path, body, expectSub] of [
    ["/api/library/opac/renew", { itemIds: ["A", "B"] }, "Renewed 2"],
    ["/api/library/rooms/carrel/book", { room: "3" }, "Booked room 3"],
    ["/api/library/rooms/carrel/cancel", { targetId: "carrel-1" }, "carrel-1"],
  ]) {
    const res = makeMockRes();
    await handleLibraryRequest(
      { method: "POST", _body: body },
      res,
      new URL(`http://localhost${path}`),
      handlers,
      deps,
    );
    assert.equal(res.statusCode, 200);
    assert.match(String(res.body), new RegExp(expectSub));
  }

  // GET /api/library/catalog/availability?ids=226822,306166
  {
    const res = makeMockRes();
    await handleLibraryRequest(
      { method: "GET" },
      res,
      new URL("http://localhost/api/library/catalog/availability?ids=226822,306166"),
      handlers,
      deps,
    );
    assert.equal(res.statusCode, 200);
    assert.match(String(res.body), /226822/);
  }

  // GET /api/library/cover?isbn=... sets strict image headers and forwards isbn
  {
    const seenCoverOpts = [];
    const res = makeMockRes();
    await handleLibraryRequest(
      { method: "GET" },
      res,
      new URL("http://localhost/api/library/cover?isbn=9789864514489"),
      handlers,
      {
        ...deps,
        coverFn: async (opts) => {
          seenCoverOpts.push(opts);
          return deps.coverFn(opts);
        },
      },
    );
    assert.equal(res.statusCode, 200);
    assert.deepEqual(seenCoverOpts, [{ url: "", isbn: "9789864514489" }]);
    assert.equal(res.headers["content-type"], "image/jpeg");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["cache-control"], "private, max-age=3600");
  }

  // GET /api/library/downloads/:fid sets attachment disposition
  {
    const res = makeMockRes();
    await handleLibraryRequest(
      { method: "GET" },
      res,
      new URL("http://localhost/api/library/downloads/101"),
      handlers,
      deps,
    );
    assert.equal(res.statusCode, 200);
    assert.match(res.headers["content-disposition"], /attachment; filename\*=UTF-8''EndNote_101\.exe/);
    assert.equal(res.headers["cache-control"], "no-store, private");
  }

  // GET /library/open/:key issues 302 redirect and maps EPORTAL_LOGIN_REQUIRED to /server-login/
  {
    const res = makeMockRes();
    await handleLibraryRequest(
      { method: "GET" },
      res,
      new URL("http://localhost/library/open/carrel"),
      handlers,
      deps,
    );
    assert.equal(res.statusCode, 302);
    assert.equal(res.headers.location, "https://library.nutc.edu.tw/sso/target/carrel");
    assert.equal(res.headers["referrer-policy"], "no-referrer");

    const loginRes = makeMockRes();
    await handleLibraryRequest(
      { method: "GET" },
      loginRes,
      new URL("http://localhost/library/open/carrel"),
      handlers,
      {
        openTargetFn: async () => {
          const err = new Error("Login needed");
          err.code = "EPORTAL_LOGIN_REQUIRED";
          throw err;
        },
      },
    );
    assert.equal(loginRes.statusCode, 302);
    assert.equal(loginRes.headers.location, "/server-login/?force=1&next=%2Flibrary");
  }

  // API error mapping preserves EPORTAL_LOGIN_REQUIRED -> 401 and EPORTAL_PROFILE_BUSY -> 409
  for (const [code, expectedStatus] of [
    ["EPORTAL_LOGIN_REQUIRED", 401],
    ["EPORTAL_PROFILE_BUSY", 409],
  ]) {
    const res = makeMockRes();
    await handleLibraryRequest(
      { method: "GET" },
      res,
      new URL("http://localhost/api/library/overview"),
      handlers,
      {
        overviewFn: async () => {
          const err = new Error("Auth/busy");
          err.code = code;
          throw err;
        },
      },
    );
    assert.equal(res.statusCode, expectedStatus);
  }
});

test("library module, server routing, CSP, logout cleanup, and frontend safety invariants hold", async () => {
  const mod = moduleById("library");
  assert.ok(mod);
  assert.equal(mod.appPath, "/library");
  const pubMod = publicModules().find((m) => m.id === "library");
  assert.equal(pubMod?.launchPath, "/library");
  assert.ok(MODULES.some((m) => m.id === "library"));

  const [server, libraryHtml, libraryJs] = await Promise.all([
    read("../server.js"),
    read("../public/library.html"),
    read("../public/library.js"),
  ]);

  assert.match(
    server,
    /import\s*\{[\s\S]*clearLibrarySession[\s\S]*handleLibraryRequest[\s\S]*\}\s*from\s*"\.\/src\/library-portal\.js"/,
  );
  assert.match(server, /warmLibraryCatalog\(\)/);
  assert.match(server, /await clearLibrarySession\(\)/);
  assert.match(server, /url\.pathname === "\/library" \|\| url\.pathname\.startsWith\("\/library\/"\)/);
  assert.match(server, /serveStatic\(req, res, "\/library\.html"\)/);
  assert.match(libraryHtml, /<script src="\/library\.js"><\/script>/);
  assert.match(libraryJs, /const BASE = "\/library"/);
  assert.deepEqual(libraryJs.match(/innerHTML\s*=/g), ["innerHTML ="]);
  assert.match(libraryJs, /svg\.innerHTML = ICONS\[name\] \|\| ICONS\.book;/);
  assert.doesNotMatch(libraryJs, /insertAdjacentHTML/);
});

test("searchLibraryCatalog rejects invalid sort orders and malformed facet tags cleanly", async () => {
  await assert.rejects(
    () => searchLibraryCatalog({ sort: "INVALID" }),
    (err) => err?.code === "LIBRARY_INVALID_PARAM" && err?.statusCode === 400,
  );
  await assert.rejects(
    () => searchLibraryCatalog({ tags: ["EVIL\tTAG"] }),
    (err) => err?.code === "LIBRARY_INVALID_PARAM" && err?.statusCode === 400,
  );
  await assert.rejects(
    () => searchLibraryCatalog({ scope: "UNKNOWN" }),
    (err) => err?.code === "LIBRARY_INVALID_PARAM" && err?.statusCode === 400,
  );
});

test("getLibraryCatalogAvailability rejects empty or non-numeric IDs", async () => {
  await assert.rejects(
    () => getLibraryCatalogAvailability(""),
    (err) => err?.code === "LIBRARY_INVALID_PARAM" && err?.statusCode === 400,
  );
  await assert.rejects(
    () => getLibraryCatalogAvailability("123,abc"),
    (err) => err?.code === "LIBRARY_INVALID_PARAM" && err?.statusCode === 400,
  );
});

test("fetchLibraryCover resolves missing covers by ISBN fallback, follows safe redirects, and rejects invalid payloads or unsafe hosts", async () => {
  const realFetch = globalThis.fetch;
  const fakeJpeg = Buffer.alloc(650, 0xab);
  try {
    // 1. Rejects malformed ISBN and empty inputs
    await assert.rejects(
      () => fetchLibraryCover({ url: "", isbn: "bad-isbn" }),
      (err) => err?.code === "LIBRARY_INVALID_PARAM" && err?.statusCode === 400,
    );
    await assert.rejects(
      () => fetchLibraryCover({ url: "", isbn: "" }),
      (err) => err?.code === "LIBRARY_COVER_DISALLOWED" && err?.statusCode === 400,
    );

    // 2. TW ISBN falls back from 200 text/html Sanmin to Google Books viewapi -> zoom=1 image
    const seenUrls1 = [];
    globalThis.fetch = async (input) => {
      const u = String(input);
      seenUrls1.push(u);
      if (u.startsWith("https://cdnec.sanmin.com.tw/")) {
        return new Response("<html>no image</html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      if (u.startsWith("https://books.google.com/books?bibkeys=")) {
        return new Response(
          'var _GBSBookInfo = {"ISBN:9789864761234":{"thumbnail_url":"http://books.google.com/books/content?id=abc&printsec=frontcover&img=1&zoom=5&edge=curl"}};',
          { status: 200, headers: { "content-type": "text/javascript" } },
        );
      }
      if (u.startsWith("https://books.google.com/books/content?")) {
        assert.match(u, /zoom=1/);
        assert.doesNotMatch(u, /edge=curl/);
        return new Response(fakeJpeg, {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        });
      }
      return new Response("not found", { status: 404 });
    };
    const twHit = await fetchLibraryCover({ url: "", isbn: "9789864761234" });
    assert.equal(twHit.contentType, "image/jpeg");
    assert.equal(twHit.buffer.length, 650);
    assert.equal(seenUrls1.some((u) => u.includes("cdnec.sanmin.com.tw")), true);

    // 3. Rejects tiny <400B image & unsafe redirect; follows safe archive.org redirect on Open Library
    const seenUrls2 = [];
    globalThis.fetch = async (input) => {
      const u = String(input);
      seenUrls2.push(u);
      if (u.startsWith("https://books.google.com/books?bibkeys=")) {
        return new Response('var _GBSBookInfo = {"ISBN:9780134685991":{}};', {
          status: 200,
          headers: { "content-type": "text/javascript" },
        });
      }
      if (u.startsWith("https://covers.openlibrary.org/")) {
        return new Response(null, {
          status: 302,
          headers: { location: "https://archive.org/download/m_covers/cover.jpg" },
        });
      }
      if (u.startsWith("https://archive.org/")) {
        return new Response(fakeJpeg, {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        });
      }
      return new Response("no", { status: 404 });
    };
    const olHit = await fetchLibraryCover({ url: "", isbn: "9780134685991" });
    assert.equal(olHit.buffer.length, 650);
    assert.equal(seenUrls2.some((u) => u.startsWith("https://archive.org/")), true);

    // 4. Rejects tiny image, SVG content-type, and unsafe redirect target to evil.example.com
    globalThis.fetch = async (input) => {
      const u = String(input);
      if (u.startsWith("https://cover.openbd.jp/")) {
        return new Response(Buffer.alloc(120, 1), {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        });
      }
      if (u.startsWith("https://books.google.com/books?bibkeys=")) {
        return new Response(
          'var _GBSBookInfo = {"ISBN:9784846021177":{"thumbnail_url":"https://books.google.com/books/content?id=svgtest&printsec=frontcover&img=1&zoom=5"}};',
          { status: 200, headers: { "content-type": "text/javascript" } },
        );
      }
      if (u.startsWith("https://books.google.com/books/content?")) {
        return new Response("<svg xmlns='http://www.w3.org/2000/svg'></svg>", {
          status: 200,
          headers: { "content-type": "image/svg+xml" },
        });
      }
      if (u.startsWith("https://covers.openlibrary.org/")) {
        return new Response(null, {
          status: 302,
          headers: { location: "https://evil.example.com/pwn.jpg" },
        });
      }
      return new Response("no", { status: 404 });
    };
    await assert.rejects(
      () => fetchLibraryCover({ url: "", isbn: "9784846021177" }),
      (err) => err?.code === "LIBRARY_COVER_NOT_FOUND" && err?.statusCode === 404,
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("fetchBookEnrichment resolves descriptions and author bios across Sanmin, Eslite, OpenBD, Google Books, and Open Library", async () => {
  const realFetch = globalThis.fetch;
  try {
    assert.equal(await fetchBookEnrichment("not-an-isbn"), null);

    // 1. TW ISBN hits Sanmin Intro1 & Intro2
    globalThis.fetch = async (input) => {
      const u = String(input);
      if (u.startsWith("https://www.sanmin.com.tw/search/index/")) {
        return new Response(
          '<div class="Title"><a href="/product/index/014043898">安那其的黑色流星</a></div>',
          { status: 200, headers: { "content-type": "text/html" } },
        );
      }
      if (u === "https://www.sanmin.com.tw/product/index/014043898") {
        return new Response(
          `<meta name="description" content="ISBN：9786263841703，頁數：320">
           <h2 id="Intro1">商品簡介</h2><div class="SectionBody">台灣青年歷史小說。</div>
           <h2 id="Intro2">作者簡介</h2><div class="SectionBody">童育園，政大台文所畢。</div>`,
          { status: 200, headers: { "content-type": "text/html" } },
        );
      }
      return new Response("miss", { status: 404 });
    };
    const twHit = await fetchBookEnrichment("978-626-384-170-3");
    assert.equal(twHit?.source, "三民書局");
    assert.equal(twHit?.description, "台灣青年歷史小說。");
    assert.equal(twHit?.authorBio, "童育園，政大台文所畢。");
    assert.equal(twHit?.pages, "320");

    // 2. TW ISBN falls back to Eslite Athena API and strips promo notice
    globalThis.fetch = async (input) => {
      const u = String(input);
      if (u.startsWith("https://www.sanmin.com.tw/")) {
        return new Response("<html>no match</html>", { status: 200 });
      }
      if (u.startsWith("https://athena.eslite.com/api/v2/search")) {
        return new Response(
          JSON.stringify({
            hits: { hit: [{ fields: { eslite_sn: "2683130603006", isbn: "9789570879988" } }] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (u === "https://athena.eslite.com/api/v1/products/2683130603006") {
        return new Response(
          JSON.stringify({
            isbn13: 9789570879988,
            descriptions: [
              {
                product_description_type_id: 2,
                name: "內容簡介",
                description:
                  "<p>【誠品會員獨家贈點】<br>贈送700點</p><p>注意事項如下：<br>1. 活動期間...</p><p>一位終身銀行員的央行二十年紀實。</p>",
              },
              {
                product_description_type_id: 6,
                name: "作者介紹",
                description: "<p>口述／彭淮南</p>",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("miss", { status: 404 });
    };
    const esliteHit = await fetchBookEnrichment("9789570879988");
    assert.equal(esliteHit?.source, "誠品線上");
    assert.equal(esliteHit?.description, "一位終身銀行員的央行二十年紀實。");
    assert.equal(esliteHit?.authorBio, "口述／彭淮南");

    // 3. JP ISBN uses OpenBD CollateralDetail TextType 03 + Contributor bio
    globalThis.fetch = async (input) => {
      const u = String(input);
      if (u.startsWith("https://api.openbd.jp/v1/get")) {
        return new Response(
          JSON.stringify([
            {
              onix: {
                CollateralDetail: {
                  TextContent: [
                    { TextType: "02", Text: "短い要約" },
                    { TextType: "03", Text: "詳細な内容紹介テキストです。" },
                  ],
                },
                DescriptiveDetail: {
                  Contributor: [{ BiographicalNote: "東京都在住の作家。" }],
                },
              },
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("miss", { status: 404 });
    };
    const jpHit = await fetchBookEnrichment("9784846021177");
    assert.equal(jpHit?.source, "OpenBD");
    assert.equal(jpHit?.description, "詳細な内容紹介テキストです。");
    assert.equal(jpHit?.authorBio, "東京都在住の作家。");

    // 4. EN ISBN uses Google Books viewapi -> #synopsistext, and another EN ISBN falls back to Open Library works
    globalThis.fetch = async (input) => {
      const u = String(input);
      if (u.includes("9780596158101") && u.includes("viewapi")) {
        return new Response(
          'var _GBSBookInfo = {"ISBN:9780596158101":{"info_url":"https://books.google.com/books?id=etibAgAAQBAJ&source=gbs_ViewAPI"}};',
          { status: 200 },
        );
      }
      if (u.startsWith("https://books.google.com/books?id=etibAgAAQBAJ")) {
        return new Response(
          '<div id="synopsistext"><p>Master Python for real applications.</p><p>Includes web and GUI tutorials.</p></div>',
          { status: 200 },
        );
      }
      if (u.includes("9780134685991") && u.includes("viewapi")) {
        return new Response("var _GBSBookInfo = {};", { status: 200 });
      }
      if (u === "https://openlibrary.org/isbn/9780134685991.json") {
        return new Response(
          JSON.stringify({ works: [{ key: "/works/OL18125943W" }] }),
          { status: 200 },
        );
      }
      if (u === "https://openlibrary.org/works/OL18125943W.json") {
        return new Response(
          JSON.stringify({ description: { value: "Comprehensive guide to Java best practices." } }),
          { status: 200 },
        );
      }
      return new Response("miss", { status: 404 });
    };
    const gbHit = await fetchBookEnrichment("9780596158101");
    assert.equal(gbHit?.source, "Google Books");
    assert.equal(gbHit?.description, "Master Python for real applications.\n\nIncludes web and GUI tutorials.");

    const olHit = await fetchBookEnrichment("9780134685991");
    assert.equal(olHit?.source, "Open Library");
    assert.equal(olHit?.description, "Comprehensive guide to Java best practices.");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("library hub uses custom accessible glass listboxes instead of native selects", async () => {
  const [js, css] = await Promise.all([
    readFile(new URL("../public/library.js", import.meta.url), "utf8"),
    readFile(new URL("../public/library.css", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(js, /\bh\(\s*["']select["']/);
  assert.doesNotMatch(js, /\bh\(\s*["']option["']/);
  assert.match(js, /function createSelect\(/);
  assert.match(js, /"aria-haspopup":\s*"listbox"/);
  assert.match(js, /role:\s*"listbox"/);
  assert.match(js, /role:\s*"option"/);
  assert.match(js, /menu\.inert\s*=\s*!visible/);
  assert.match(js, /"data-state":\s*"closed"/);

  assert.match(css, /\.select-menu\s*\{/);
  assert.match(css, /\.select-menu\[data-state="open"\]\s*\{/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test("fetchLibraryCover throttles cdnec.sanmin.com.tw, reuses cookies, retries timeouts, and supports ETag 304", async () => {
  const realFetch = globalThis.fetch;
  const fakeJpeg = Buffer.alloc(720, 0xcd);
  await clearLibrarySession();

  try {
    let activeSanmin = 0;
    let peakSanmin = 0;
    let attemptCount = 0;
    const seenCookies = [];

    globalThis.fetch = async (input, init = {}) => {
      const u = String(input);
      if (u.startsWith("https://cdnec.sanmin.com.tw/")) {
        activeSanmin += 1;
        peakSanmin = Math.max(peakSanmin, activeSanmin);
        seenCookies.push(init.headers?.Cookie || "");
        try {
          attemptCount += 1;
          await new Promise((r) => setTimeout(r, 15));
          // Fail the first attempt for book 2 with a transient timeout to verify automatic retry.
          if (u.includes("986000002") && attemptCount === 2) {
            throw new DOMException("Timed out", "TimeoutError");
          }
          return new Response(fakeJpeg, {
            status: 200,
            headers: {
              "content-type": "image/jpeg",
              "set-cookie": "TS01f9b234=warmtoken123; Path=/; Domain=.cdnec.sanmin.com.tw",
            },
          });
        } finally {
          activeSanmin -= 1;
        }
      }
      return new Response("not found", { status: 404 });
    };

    const hits = await Promise.all([
      fetchLibraryCover({ url: "https://cdnec.sanmin.com.tw/product_images/986/986000001.jpg", isbn: "9789860000016" }),
      fetchLibraryCover({ url: "https://cdnec.sanmin.com.tw/product_images/986/986000002.jpg", isbn: "9789860000023" }),
      fetchLibraryCover({ url: "https://cdnec.sanmin.com.tw/product_images/986/986000003.jpg", isbn: "9789860000030" }),
      fetchLibraryCover({ url: "https://cdnec.sanmin.com.tw/product_images/986/986000004.jpg", isbn: "9789860000047" }),
    ]);

    assert.equal(hits.length, 4);
    assert.ok(peakSanmin <= 2, `Expected Sanmin concurrency <= 2, got ${peakSanmin}`);
    assert.equal(seenCookies[0], "");
    assert.equal(seenCookies.some((c) => c.includes("TS01f9b234=warmtoken123")), true);
    assert.ok(hits[0].etag && hits[0].etag.startsWith('"'));

    // GET /api/library/cover returns ETag and responds 304 when If-None-Match matches
    const res304 = makeMockRes();
    const deps = {
      overviewFn: async () => ({}),
      catalogFn: async () => ({ items: [] }),
      availabilityFn: async () => ({ availability: {} }),
      itemDetailFn: async () => ({}),
      renewFn: async () => ({}),
      databasesFn: async () => ({}),
      calendarFn: async () => ({}),
      bookCarrelFn: async () => ({}),
      cancelCarrelFn: async () => ({}),
      coverFn: async () => ({ contentType: "image/jpeg", buffer: fakeJpeg, etag: hits[0].etag }),
      downloadFn: async () => ({}),
      openUrlFn: async () => OPAC_ORIGIN,
    };
    await handleLibraryRequest(
      { method: "GET", headers: { "if-none-match": hits[0].etag } },
      res304,
      new URL("http://localhost/api/library/cover?isbn=9789860000016"),
      makeHandlers(),
      deps,
    );
    assert.equal(res304.statusCode, 304);
    assert.equal(res304.headers["etag"], hits[0].etag);
    assert.equal(res304.headers["cache-control"], "private, max-age=3600");
  } finally {
    globalThis.fetch = realFetch;
    await clearLibrarySession();
  }
});

test("library catalog images optimize fetchpriority without mixing high priority and lazy loading", async () => {
  const js = await read("../public/library.js");
  assert.match(js, /fetchpriority:\s*index === 0 \? "high" : null/);
  assert.match(js, /loading:\s*index >= 6 \? "lazy" : null/);
  assert.doesNotMatch(js, /fetchpriority:\s*"low"/);
});

test("library catalog supports separate list and icon cover-grid views", async () => {
  const [js, css] = await Promise.all([
    read("../public/library.js"),
    read("../public/library.css"),
  ]);
  assert.match(js, /id:\s*"catalogViewToggle"/);
  assert.match(js, /state\.catalogView === "grid"/);
  assert.match(js, /function renderBookCard\(/);
  assert.match(css, /\.book-grid\s*\{/);
  assert.match(css, /aspect-ratio:\s*3 \/ 4/);
  assert.match(css, /grid-template-rows:\s*subgrid/);
});

test("prefetchCatalogCovers preserves proxy url from normalized items for exact cacheKey hits", async () => {
  const realFetch = globalThis.fetch;
  const fakeJpeg = Buffer.alloc(680, 0xef);
  await clearLibrarySession();

  try {
    let fetchCount = 0;
    const expectedUrl = "https://ntit.ent.sirsidynix.net/custom/cover.jpg";
    globalThis.fetch = async (input) => {
      const u = String(input);
      if (u === expectedUrl) {
        fetchCount += 1;
        return new Response(fakeJpeg, {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        });
      }
      return new Response("not found", { status: 404 });
    };

    prefetchCatalogCovers([
      {
        isbn: "9789864514489",
        coverProxyUrl: `/api/library/cover?url=${encodeURIComponent(expectedUrl)}&isbn=9789864514489`,
      },
    ]);

    const hit = await fetchLibraryCover({ url: expectedUrl, isbn: "9789864514489" });
    assert.equal(hit.buffer.length, 680);
    assert.equal(fetchCount, 1);
  } finally {
    globalThis.fetch = realFetch;
    await clearLibrarySession();
  }
});

test("searchLibraryCatalog validates pageSize and handleLibraryRequest forwards it", async () => {
  for (const badSize of [0, 60, "abc"]) {
    await assert.rejects(
      () => searchLibraryCatalog({ pageSize: badSize }),
      (err) => err?.code === "LIBRARY_INVALID_PARAM" && err?.statusCode === 400,
    );
  }

  let capturedSearch = null;
  const res = makeMockRes();
  const handlers = {
    sendJson(r, code, payload) {
      r.statusCode = code;
      r.body = JSON.stringify(payload);
    },
    sendError(r, code, message, errCode) {
      r.statusCode = code;
      r.body = JSON.stringify({ error: message, code: errCode });
    },
    readJsonBody: async () => ({}),
  };
  await handleLibraryRequest(
    { method: "GET" },
    res,
    new URL("http://localhost/api/library/catalog/search?q=ai&pageSize=36&page=2"),
    handlers,
    {
      searchCatalogFn: async (opts) => {
        capturedSearch = opts;
        return { items: [], totalResults: 0, totalPages: 1, page: 2, pageSize: 36 };
      },
    },
  );
  assert.equal(res.statusCode, 200);
  assert.equal(capturedSearch.pageSize, "36");
  assert.equal(capturedSearch.page, "2");
});

test("getLibraryCatalogAvailability chunks 36 IDs into parallel 24 + 12 OPAC requests and rejects > 48", async () => {
  await clearLibrarySession();
  const realFetch = globalThis.fetch;
  const tooMany = Array.from({ length: 49 }, (_, i) => String(100000 + i)).join(",");
  await assert.rejects(
    () => getLibraryCatalogAvailability(tooMany),
    (err) => err?.code === "LIBRARY_INVALID_PARAM" && err?.statusCode === 400,
  );

  const fetchedUrls = [];
  globalThis.fetch = async (input) => {
    const u = String(input);
    fetchedUrls.push(u);
    const matches = [...u.matchAll(/SD_ILS:(\d+)/g)].map((m) => m[1]);
    return new Response(
      JSON.stringify(
        matches.map((id) => ({
          titleId: id,
          availableCount: "1",
          copyCount: "2",
          holdCount: "0",
          holdable: true,
        })),
      ),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  try {
    const ids36 = Array.from({ length: 36 }, (_, i) => String(200000 + i)).join(",");
    const res = await getLibraryCatalogAvailability(ids36);
    assert.equal(Object.keys(res.items).length, 36);
    assert.equal(fetchedUrls.length, 2);
    const batchSizes = fetchedUrls.map((u) => [...u.matchAll(/SD_ILS:(\d+)/g)].length);
    assert.deepEqual(batchSizes, [24, 12]);
  } finally {
    globalThis.fetch = realFetch;
    await clearLibrarySession();
  }
});

test("library UI exposes persisted catalogPageSize selector with 12/24/36/48 options", async () => {
  const js = await read("../public/library.js");
  assert.match(js, /id:\s*"catalogPageSizeSelect"/);
  assert.match(js, /nutc\.library\.catalogPageSize/);
  for (const n of ["12", "24", "36", "48"]) {
    assert.match(js, new RegExp(`\\["${n}",\\s*"每頁 ${n} 筆"\\]`));
  }
});

test("getLibraryCatalogItem merges OPAC lookuptitleinfo shelf zones (e.g. 10F中文書區) into holdings", async () => {
  await clearLibrarySession();
  const realFetch = globalThis.fetch;
  const detailPath = "/client/zh_TW/NUTC/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:999001/one";

  globalThis.fetch = async (input) => {
    const u = String(input);
    if (u.includes(":loadavailability")) {
      return new Response(
        JSON.stringify([
          { titleId: "999001", availableCount: "1", copyCount: "2", holdCount: "0", holdable: true },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (u.includes(":lookuptitleinfo")) {
      return new Response(
        JSON.stringify({
          childRecords: [
            { LIBRARY: "臺中科技大學 - 三民總館", barcode: "389752", SD_ITEM_STATUS: "10F中文書區" },
            { LIBRARY: "臺中科技大學 - 三民總館", barcode: "389753", SD_ITEM_STATUS: "到期 2026/12/7" },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (u.includes("/search/detailnonmodal/")) {
      return new Response(
        `
          <div class="displayElementText INITIAL_TITLE_SRCH">中文現代詩選</div>
          <table>
            <tr class="detailItemsTableRow">
              <td class="detailItemsTable_LIBRARY"><div id="asyncFieldDefault0">臺中科技大學 - 三民總館</div></td>
              <td class="detailItemsTable_ITYPE">圖書</td>
              <td class="detailItemsTable_BARCODE">389752</td>
              <td class="detailItemsTable_CALLNUMBER">861.57 1323 114</td>
              <td class="detailItemsTable_SD_ITEM_STATUS"><div id="asyncFieldDefault1">未知</div></td>
            </tr>
            <tr class="detailItemsTableRow">
              <td class="detailItemsTable_LIBRARY"><div id="asyncFieldDefault2">臺中科技大學 - 三民總館</div></td>
              <td class="detailItemsTable_ITYPE">圖書</td>
              <td class="detailItemsTable_BARCODE">389753</td>
              <td class="detailItemsTable_CALLNUMBER">861.57 1323 114 c.2</td>
              <td class="detailItemsTable_SD_ITEM_STATUS"><div id="asyncFieldDefault3">未知</div></td>
            </tr>
          </table>
        `,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }
    return new Response("", { status: 404 });
  };

  try {
    const item = await getLibraryCatalogItem(detailPath);
    assert.equal(item.holdings.length, 2);
    assert.equal(item.holdings[0].status, "10F中文書區");
    assert.equal(item.holdings[1].status, "到期 2026/12/7");
  } finally {
    globalThis.fetch = realFetch;
    await clearLibrarySession();
  }
});

test("library UI styles shelf-zone holding status chips cleanly", async () => {
  const js = await read("../public/library.js");
  assert.match(js, /function holdingStatusTone\(/);
  assert.match(js, /書區/);
  assert.match(js, /到期/);
});

test("library catalog supports infinite scrolling with append-only DOM updates", async () => {
  const [js, css] = await Promise.all([
    read("../public/library.js"),
    read("../public/library.css"),
  ]);
  assert.match(js, /IntersectionObserver/);
  assert.match(js, /id:\s*"catalogLoadSentinel"/);
  assert.match(js, /id:\s*"catalogResultsList"/);
  assert.match(js, /async function loadNextCatalogPage\(/);
  assert.match(js, /listEl\.append\(/);
  assert.match(css, /\.catalog-feed-foot\s*\{/);
  assert.match(css, /\.infinite-sentinel\s*\{/);
});

test("searchLibraryCatalog resolves single-hit SirsiDynix detail redirect instead of returning empty list", async () => {
  await clearLibrarySession();
  const realFetch = globalThis.fetch;
  const detailUrl =
    "https://ntit.ent.sirsidynix.net/client/zh_TW/NUTC/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:858267/one";

  globalThis.fetch = async (input) => {
    const u = String(input);
    if (u.includes("/search/results")) {
      return new Response("", {
        status: 302,
        headers: { Location: detailUrl },
      });
    }
    if (u === detailUrl) {
      return new Response(
        `
          <div class="displayElementText text-p INITIAL_TITLE_SRCH">賜給名偵探甜美的死亡</div>
          <div class="displayElementText text-p INITIAL_AUTHOR_SRCH">方丈貴惠, 1984- 著</div>
          <div class="displayElementText text-p PUBLICATION_INFO">臺北市 : 獨步文化, 2023[民112]</div>
          <div class="displayElementText text-p ISBN">9786267226278</div>
          <table>
            <tr class="detailItemsTableRow">
              <td class="detailItemsTable_LIBRARY">臺中科技大學 - 三民總館</td>
              <td class="detailItemsTable_CALLNUMBER">861.57 0555-2 112</td>
              <td class="detailItemsTable_BARCODE">382599</td>
            </tr>
          </table>
        `,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }
    if (u.includes(":loadavailability")) {
      return new Response(
        JSON.stringify([
          { titleId: "858267", availableCount: "1", copyCount: "1", holdCount: "0", holdable: true },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("", { status: 404 });
  };

  try {
    const res = await searchLibraryCatalog({ q: "9786267226278" });
    assert.equal(res.totalResults, 1);
    assert.equal(res.totalPages, 1);
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].id, "858267");
    assert.equal(res.items[0].title, "賜給名偵探甜美的死亡");
    assert.equal(res.items[0].author, "方丈貴惠 著");
    assert.equal(res.items[0].callNumber, "861.57 0555-2 112");
  } finally {
    globalThis.fetch = realFetch;
    await clearLibrarySession();
  }
});

test("handleLibraryRequest manages persisted library favorites and UI exposes /library/favorites", async () => {
  const store = new DashboardPreferenceStore();
  // Prevent touching real data file in unit tests
  store.persist = async () => {};
  const handlers = makeHandlers();

  const postRes = makeMockRes();
  assert.equal(
    await handleLibraryRequest(
      {
        method: "POST",
        _body: {
          id: "858267",
          title: "賜給名偵探甜美的死亡",
          author: "方丈貴惠 著",
          isbn: "9786267226278",
          detailPath: "/client/zh_TW/NUTC/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:858267/one",
          coverProxyUrl: "/api/library/cover?isbn=9786267226278",
        },
      },
      postRes,
      new URL("http://localhost/api/library/favorites"),
      handlers,
      { favoritesStore: store },
    ),
    true,
  );
  assert.equal(postRes.statusCode, 200);
  const posted = JSON.parse(postRes.body);
  assert.equal(posted.items.length, 1);
  assert.equal(posted.items[0].id, "858267");

  const getRes = makeMockRes();
  await handleLibraryRequest(
    { method: "GET" },
    getRes,
    new URL("http://localhost/api/library/favorites"),
    handlers,
    { favoritesStore: store },
  );
  assert.equal(getRes.statusCode, 200);
  assert.equal(JSON.parse(getRes.body).items.length, 1);

  const delRes = makeMockRes();
  await handleLibraryRequest(
    { method: "DELETE" },
    delRes,
    new URL("http://localhost/api/library/favorites/858267"),
    handlers,
    { favoritesStore: store },
  );
  assert.equal(delRes.statusCode, 200);
  assert.equal(JSON.parse(delRes.body).items.length, 0);

  const [js, css] = await Promise.all([
    read("../public/library.js"),
    read("../public/library.css"),
  ]);
  assert.match(js, /favorites:\s*"favorites"/);
  assert.match(js, /function renderFavoritesView\(/);
  assert.match(js, /function renderFavoriteButton\(/);
  assert.match(css, /\.fav-btn\[aria-pressed="true"\]/);
  assert.match(css, /\.book-row-action::after/);
});

test("handleLibraryRequest dispatches OPAC My Lists proxy routes", async () => {
  const handlers = makeHandlers();
  const calls = [];
  const samplePayload = {
    ok: true,
    activeListId: "42",
    activeListName: "專題書單",
    canSaveTemp: false,
    canCreateList: true,
    lists: [
      { id: "42", name: "專題書單", isTemp: false, active: true, count: 1, canDelete: true },
      { id: "0", name: "臨時清單", isTemp: true, active: false, count: 0, canDelete: false },
    ],
    items: [{ id: "858267", title: "賜給名偵探甜美的死亡" }],
  };

  const deps = {
    opacMyListsFn: async (opts) => {
      calls.push(["get", opts]);
      return samplePayload;
    },
    opacMyListCreateFn: async (opts) => {
      calls.push(["create", opts]);
      return samplePayload;
    },
    opacMyListDeleteFn: async (opts) => {
      calls.push(["deleteList", opts]);
      return { ...samplePayload, activeListId: "0", items: [] };
    },
    opacMyListAddFn: async (opts) => {
      calls.push(["addItem", opts]);
      return samplePayload;
    },
    opacMyListRemoveFn: async (opts) => {
      calls.push(["removeItem", opts]);
      return { ...samplePayload, items: [] };
    },
    opacMyListTransferFn: async (opts) => {
      calls.push(["transfer", opts]);
      return samplePayload;
    },
  };

  const r1 = makeMockRes();
  await handleLibraryRequest(
    { method: "GET" },
    r1,
    new URL("http://localhost/api/library/opac/mylists?listId=42&refresh=1"),
    handlers,
    deps,
  );
  assert.equal(r1.statusCode, 200);

  const r2 = makeMockRes();
  await handleLibraryRequest(
    { method: "POST", _body: { name: "新清單", fromTemp: false } },
    r2,
    new URL("http://localhost/api/library/opac/mylists/lists"),
    handlers,
    deps,
  );
  assert.equal(r2.statusCode, 200);

  const r3 = makeMockRes();
  await handleLibraryRequest(
    { method: "POST", _body: { titleId: "858267", listId: "42" } },
    r3,
    new URL("http://localhost/api/library/opac/mylists/items"),
    handlers,
    deps,
  );
  assert.equal(r3.statusCode, 200);

  const r4 = makeMockRes();
  await handleLibraryRequest(
    { method: "DELETE" },
    r4,
    new URL("http://localhost/api/library/opac/mylists/items/858267?listId=42"),
    handlers,
    deps,
  );
  assert.equal(r4.statusCode, 200);

  const r5 = makeMockRes();
  await handleLibraryRequest(
    { method: "POST", _body: { titleIds: ["858267"], fromListId: "42", destListId: "0", mode: "COPY" } },
    r5,
    new URL("http://localhost/api/library/opac/mylists/items/transfer"),
    handlers,
    deps,
  );
  assert.equal(r5.statusCode, 200);

  const r6 = makeMockRes();
  await handleLibraryRequest(
    { method: "DELETE" },
    r6,
    new URL("http://localhost/api/library/opac/mylists/lists/42"),
    handlers,
    deps,
  );
  assert.equal(r6.statusCode, 200);

  assert.deepEqual(calls, [
    ["get", { listId: "42", force: true }],
    ["create", { name: "新清單", fromTemp: false }],
    ["addItem", { titleId: "858267", listId: "42", makeDefault: false }],
    ["removeItem", { titleIds: ["858267"], listId: "42" }],
    ["transfer", { titleIds: ["858267"], fromListId: "42", destListId: "0", mode: "COPY" }],
    ["deleteList", { listId: "42" }],
  ]);
});

test("loginOpacPatron handles showLoginError and persists OPAC session cookie on success", async () => {
  await clearLibrarySession();
  const realFetch = globalThis.fetch;
  let signedIn = false;

  const unauthHtml = `
    <a id="listLoginLink" href="#">登入</a>
    <div id="loginFormZone" class="loginForm t-zone">
      <form id="loginPageForm" method="post" action="/client/zh_TW/NUTC/search/mylists.template.patronloginform.loginpageform/true?">
        <input type="hidden" name="t:formdata" value="FD_LOGIN" />
        <input id="textfield" name="textfield" type="text" />
        <input id="textfield_0" name="textfield_0" type="text" />
        <input id="hidden" name="hidden" type="hidden" value="SYMWS" />
        <input id="j_username" name="j_username" type="text" />
        <input id="j_password" name="j_password" type="password" />
        <input id="submit_0" name="submit_0" type="submit" value="登入" />
      </form>
    </div>
  `;
  const authHtml = `
    <ul id="myLists_lists">
      <li id="lists_li:0" class="selected">
        <a class="myListLink" href="/client/zh_TW/NUTC/search/mylists/0?">臨時清單 (0)</a>
      </li>
    </ul>
    <div id="myListTitle"><span class="myListName">臨時清單</span></div>
  `;

  globalThis.fetch = async (input, init = {}) => {
    const u = String(input);
    const cookieHdr = init?.headers?.Cookie || "";
    if (u.includes("mylists.template.patronloginform.loginpageform")) {
      const bodyStr = String(init.body || "");
      const params = new URLSearchParams(bodyStr);
      assert.equal(params.get("t:formdata"), "FD_LOGIN");
      assert.equal(params.get("hidden"), "SYMWS");
      if (params.get("j_password") !== "goodpass") {
        return new Response(
          JSON.stringify({
            inits: [
              "PatronLogin.showLoginError(true, '\\u767B\\u5165\\u5931\\u6557\\u3002\\u518D\\u8A66\\u4E00\\u6B21\\u3002');",
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      signedIn = true;
      return new Response(
        JSON.stringify({ zones: {} }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            "set-cookie": "JSESSIONID=OPAC_SESSION_OK; Path=/; HttpOnly",
          },
        },
      );
    }
    if (u.includes("/search/mylists")) {
      const hasSession = signedIn && cookieHdr.includes("JSESSIONID=OPAC_SESSION_OK");
      return new Response(hasSession ? authHtml : unauthHtml, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    return new Response("", { status: 404 });
  };

  try {
    await assert.rejects(
      () => loginOpacPatron({ username: "S1411501046", password: "wrong" }),
      (err) =>
        err?.code === "LIBRARY_OPAC_AUTH_FAILED" &&
        err?.statusCode === 401 &&
        err?.message === "登入失敗。再試一次。",
    );

    const ok = await loginOpacPatron({
      username: "S1411501046",
      password: "goodpass",
    });
    assert.deepEqual(ok, { ok: true });

    const lists = await getOpacMyLists({ force: true });
    assert.equal(lists.activeListName, "臨時清單");
    assert.equal(lists.lists.length, 1);
  } finally {
    globalThis.fetch = realFetch;
    await clearLibrarySession();
  }
});

test("handleLibraryRequest dispatches POST /api/library/opac/login and UI exposes #opacLoginForm", async () => {
  const [js, handlers] = await Promise.all([
    read("../public/library.js"),
    Promise.resolve({
      sendJson(r, code, payload) {
        r.statusCode = code;
        r.body = JSON.stringify(payload);
      },
      sendError(r, code, message, errCode) {
        r.statusCode = code;
        r.body = JSON.stringify({ error: message, code: errCode });
      },
      readJsonBody: async (req) => req._body || {},
    }),
  ]);
  assert.match(js, /id:\s*"opacLoginForm"/);
  assert.match(js, /LIBRARY_OPAC_LOGIN_REQUIRED/);

  let received = null;
  const r = makeMockRes();
  const handled = await handleLibraryRequest(
    { method: "POST", _body: { username: "S123", password: "456" } },
    r,
    new URL("http://localhost/api/library/opac/login"),
    handlers,
    {
      opacLoginFn: async (creds) => {
        received = creds;
        return { ok: true };
      },
    },
  );
  assert.equal(handled, true);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(received, { username: "S123", password: "456" });
});

test("library workspace preloading wires server warmup and client snapshot/list/detail prefetch", async () => {
  assert.equal(typeof warmLibraryWorkspace, "function");
  const [js, html] = await Promise.all([
    read("../public/library.js"),
    read("../public/library.html"),
  ]);
  assert.match(html, /rel="preload" href="\/fonts\/albert-sans\.woff2"/);
  assert.match(js, /function hydrateLibrarySnapshot\(/);
  assert.match(js, /function scheduleAllListsPrefetch\(/);
  assert.match(js, /function scheduleWorkspacePreload\(/);
  assert.match(js, /function prefetchBookDetail\(/);
  assert.match(js, /function prefetchRouteData\(/);
});

test("fetchLibraryCover resolves Japanese ISBNs via Kinokuniya/NDL and title-matches Sanmin fallback", async () => {
  const realFetch = globalThis.fetch;
  const fakeJpeg = Buffer.alloc(720, 0xcd);
  await clearLibrarySession();

  try {
    // 1. Japanese 9784... ISBN hits Kinokuniya CDN using deterministic ISBN-10 conversion (9784062632577 -> 4062632578)
    const seenUrls = [];
    globalThis.fetch = async (input) => {
      const u = String(input);
      seenUrls.push(u);
      if (u === "https://www.kinokuniya.co.jp/images/goods/ar2/web/imgdata2/large/40626/4062632578.jpg") {
        return new Response(fakeJpeg, {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        });
      }
      return new Response("not found", { status: 404 });
    };
    const kinoHit = await fetchLibraryCover({ url: "", isbn: "9784062632577" });
    assert.equal(kinoHit.buffer.length, 720);
    assert.equal(
      seenUrls.includes("https://www.kinokuniya.co.jp/images/goods/ar2/web/imgdata2/large/40626/4062632578.jpg"),
      true,
    );

    // 2. When ISBN misses all CDNs, title fallback picks matched Sanmin cover while skipping mismatched titles
    await clearLibrarySession();
    globalThis.fetch = async (input) => {
      const u = String(input);
      if (u.startsWith("https://www.sanmin.com.tw/search/index/?ct=K")) {
        return new Response(
          `
            <img alt="無關的書名" src="https://cdnec.sanmin.com.tw/product_images/999/999000001.jpg" />
            <img alt="&#20154;&#38291;&#22833;&#26684;&#65306;&#22826;&#23472;&#27835;" src="https://cdnec.sanmin.com.tw/product_images/986/986384501.jpg" />
          `,
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }
      if (u === "https://cdnec.sanmin.com.tw/product_images/986/986384501.jpg") {
        return new Response(fakeJpeg, {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        });
      }
      if (u === "https://cdnec.sanmin.com.tw/product_images/999/999000001.jpg") {
        throw new Error("Should not fetch mismatched Sanmin cover");
      }
      return new Response("not found", { status: 404 });
    };
    const titleHit = await fetchLibraryCover({
      url: "",
      isbn: "9784041099100",
      title: "人間失格.桜桃",
      author: "太宰治",
    });
    assert.equal(titleHit.buffer.length, 720);
  } finally {
    globalThis.fetch = realFetch;
    await clearLibrarySession();
  }
});

test("getLibraryCatalogMarc prefers SYMWS JSON and falls back to detailnonmodal HTML", async () => {
  await clearLibrarySession();
  const realFetch = globalThis.fetch;

  try {
    // 1. Official SYMWS JSON path
    globalThis.fetch = async (input) => {
      const u = String(input);
      if (u.includes("symws201604400947/rest/standard/lookupTitleInfo") && u.includes("titleID=865580")) {
        return new Response(
          JSON.stringify({
            TitleInfo: [
              {
                BibliographicInfo: {
                  MarcEntryInfo: [
                    { entryID: "001", indicators: "  ", text: "865580" },
                    { entryID: "245", indicators: "10", text: "偵探的五個季節" },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("", { status: 404 });
    };
    const symwsMarc = await getLibraryCatalogMarc("SD_ILS:865580");
    assert.equal(symwsMarc.titleId, "865580");
    assert.equal(symwsMarc.source, "symws");
    assert.equal(symwsMarc.entries[1].tag, "245");
    assert.equal(symwsMarc.entries[1].text, "偵探的五個季節");

    // 2. Fallback when SYMWS TLS/host fails
    await clearLibrarySession();
    globalThis.fetch = async (input) => {
      const u = String(input);
      if (u.includes("symws201604400947")) {
        throw new Error("CERT_HAS_EXPIRED");
      }
      if (u.includes("/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:910001/one")) {
        return new Response(
          `<div class="displayElementText INITIAL_TITLE_SRCH">深入淺出系統設計</div>
           <div class="displayElementText PERSONAL_AUTHOR">Alex Xu</div>
           <div class="displayElementText ISBN">9789860000001</div>`,
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }
      return new Response("", { status: 404 });
    };
    const fallbackMarc = await getLibraryCatalogMarc("910001");
    assert.equal(fallbackMarc.source, "detail");
    assert.equal(fallbackMarc.entries.find((e) => e.tag === "245")?.text, "深入淺出系統設計");
    assert.equal(fallbackMarc.entries.find((e) => e.tag === "020")?.text, "9789860000001");
  } finally {
    globalThis.fetch = realFetch;
    await clearLibrarySession();
  }
});

test("getOpacHoldPreview and placeOpacHold require OPAC auth and submit Tapestry hold requests", async () => {
  await clearLibrarySession();
  const realFetch = globalThis.fetch;
  const submittedUrls = [];
  let authed = false;

  globalThis.fetch = async (input, init = {}) => {
    const u = String(input);
    if (u.includes("mylists.template.patronloginform.loginpageform")) {
      authed = true;
      return new Response(JSON.stringify({ zones: {} }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "set-cookie": "JSESSIONID=HOLD_SESSION_OK; Path=/; HttpOnly",
        },
      });
    }
    if (u.includes("/search/mylists")) {
      if (authed) {
        return new Response(
          `<ul id="myLists_lists"><li id="lists_li:0" class="selected"><a href="#">臨時清單 (0)</a></li></ul>`,
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }
      return new Response(
        `<a id="listLoginLink" href="#">登入</a>
         <form id="loginPageForm" method="post" action="/client/zh_TW/NUTC/search/mylists.template.patronloginform.loginpageform/true?">
           <input type="hidden" name="t:formdata" value="FD_LOGIN" />
           <input id="j_username" name="j_username" /><input id="j_password" name="j_password" />
         </form>`,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }
    if (u.includes("/search/account")) {
      if (!authed) {
        return new Response(
          `<form id="loginPageForm"><input id="j_username" name="j_username" /></form>`,
          {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          },
        );
      }
      return new Response(`<div id="checkoutsTab">已登入</div>`, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    if (u.includes("/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:865580/one")) {
      return new Response(
        `<a href="#" onclick="open('/client/zh_TW/NUTC/search/detailnonmodal.detail.resultactions:placehold/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:865580/false?d=ent:1')">現在預約</a>`,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }
    if (u.includes("detailnonmodal.detail.resultactions:placehold")) {
      return new Response(
        JSON.stringify({
          inits: [
            "PlaceHoldDialog.setup('現在預約','/client/zh_TW/NUTC/search/detailnonmodal.placeholdnonmobile:holditems?d=ent:1','',false);",
          ],
          content: `
            <table id="holdTable">
              <tr>
                <td><div class="holdTitle" id="SD_ILS:865580">偵探的五個季節</div></td>
                <td>
                  <select id="pickupSelectSD_ILS:865580">
                    <option value="SM" selected>臺中科技大學 - 三民總館</option>
                    <option value="MS">臺中科技大學 - 民生分館</option>
                  </select>
                </td>
                <td><input type="hidden" id="itemIdSD_ILS:865580" value="" /></td>
              </tr>
            </table>
            <button onclick="submitHolds('1')">確定</button>
          `,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (u.includes("detailnonmodal.placeholdnonmobile:holditems") && init.method === "POST") {
      submittedUrls.push(u);
      return new Response(
        JSON.stringify({
          messages: { ok: "成功：偵探的五個季節（三民總館）" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("", { status: 404 });
  };

  try {
    // 1. Login into OPAC first, then preview + submit hold
    await loginOpacPatron({ username: "S1411501046", password: "good" });
    const preview = await getOpacHoldPreview("865580");
    assert.equal(preview.holdable, true);
    assert.equal(preview.items[0].pickupOptions.length, 2);

    const holdRes = await placeOpacHold({
      titleId: "865580",
      pickupLibrary: "MS",
    });
    assert.equal(holdRes.ok, true);
    assert.equal(holdRes.pickupLibrary, "MS");
    assert.equal(holdRes.message, "成功：偵探的五個季節（三民總館）");
    assert.equal(
      submittedUrls[0],
      "https://ntit.ent.sirsidynix.net/client/zh_TW/NUTC/search/detailnonmodal.placeholdnonmobile:holditems/1/SD_ILS:865580$007c$007c$007c/MS$007c$007c$007c/$N/false$007c$007c$007c/$N?d=ent:1",
    );

    // 2. Logged-in session whose OPAC account page requires login returns 401 LIBRARY_OPAC_LOGIN_REQUIRED
    authed = false;
    await assert.rejects(
      () => getOpacHoldPreview("865580"),
      (err) => err?.code === "LIBRARY_OPAC_LOGIN_REQUIRED" && err?.statusCode === 401,
    );

    // 3. Even if /search/account lacks #loginPageForm AND lacks patron markers, :placehold is never called
    let calledPlaceHold = false;
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const u = String(input);
      if (u.includes("/search/account")) {
        return new Response("<html><body>OPAC Session Reset</body></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      if (u.includes("resultactions:placehold")) {
        calledPlaceHold = true;
      }
      return prevFetch(input, init);
    };
    await assert.rejects(
      () => getOpacHoldPreview("865580"),
      (err) => err?.code === "LIBRARY_OPAC_LOGIN_REQUIRED" && err?.statusCode === 401,
    );
    assert.equal(calledPlaceHold, false);

    // 4. Full https:// detailnonmodal.detail.resultactions:placehold URL without /false gets /false appended before ?d=...
    let requestedHoldUrl = "";
    globalThis.fetch = async (input, init) => {
      const u = String(input);
      if (u.includes("/search/account")) {
        return new Response(
          "<html><body><div id='checkoutsTab'>借閱 總計: 0</div></body></html>",
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }
      if (u.includes("/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:84337/one")) {
        return new Response(
          `<script>placeHold('https://ntit.ent.sirsidynix.net/client/zh_TW/NUTC/search/detailnonmodal.detail.resultactions:placehold/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:84337?d=ent%3A84337');</script>`,
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }
      if (u.includes("resultactions:placehold/")) {
        requestedHoldUrl = u;
        return new Response(
          JSON.stringify({
            inits: [
              {
                evalScript: [
                  "PlaceHoldDialog.setup('現在預約','/client/zh_TW/NUTC/search/detailnonmodal.placeholdnonmobile:holditems?d=ent%3A84337','',false);",
                ],
              },
            ],
            content: `<div class="holdTitle" id="SD_ILS:84337">經濟學</div><select id="pickupSelectSD_ILS:84337"><option value="SM" selected>三民總館</option></select><button onclick="submitHolds('1')">送出</button>`,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return prevFetch(input, init);
    };
    const fullUrlPreview = await getOpacHoldPreview("84337");
    assert.equal(
      requestedHoldUrl,
      "https://ntit.ent.sirsidynix.net/client/zh_TW/NUTC/search/detailnonmodal.detail.resultactions:placehold/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:84337/false?d=ent%3A84337",
    );
    assert.equal(fullUrlPreview.holdable, true);
    assert.equal(fullUrlPreview.items[0].holdId, "SD_ILS:84337");
  } finally {
    globalThis.fetch = realFetch;
    await clearLibrarySession();
  }
});

test("handleLibraryRequest routes MARC, hold preview, and hold submission endpoints", async () => {
  const sendJson = (res, status, data) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  const sendError = (res, status, code, error) =>
    sendJson(res, status, { code, error });

  const calls = [];
  const deps = {
    marcFn: async (id) => {
      calls.push(["marc", id]);
      return { titleId: id, source: "symws", entries: [{ tag: "245", indicators: "10", text: "測試書" }] };
    },
    holdPreviewFn: async (id) => {
      calls.push(["preview", id]);
      return { titleId: id, holdable: true, items: [] };
    },
    holdFn: async (payload) => {
      calls.push(["hold", payload]);
      return { ok: true, message: "ok" };
    },
  };

  {
    const res = makeMockRes();
    const handled = await handleLibraryRequest(
      { method: "GET" },
      res,
      new URL("http://localhost/api/library/catalog/marc?id=865580"),
      { sendJson, sendError, readJsonBody: async () => ({}) },
      deps,
    );
    assert.equal(handled, true);
    assert.equal(res.statusCode, 200);
    assert.equal(JSON.parse(res.body).entries[0].text, "測試書");
  }
  {
    const res = makeMockRes();
    const handled = await handleLibraryRequest(
      { method: "GET" },
      res,
      new URL("http://localhost/api/library/opac/hold/preview?id=865580"),
      { sendJson, sendError, readJsonBody: async () => ({}) },
      deps,
    );
    assert.equal(handled, true);
    assert.equal(res.statusCode, 200);
    assert.equal(JSON.parse(res.body).holdable, true);
  }
  {
    const res = makeMockRes();
    const handled = await handleLibraryRequest(
      { method: "POST" },
      res,
      new URL("http://localhost/api/library/opac/hold"),
      {
        sendJson,
        sendError,
        readJsonBody: async () => ({ titleId: "865580", pickupLibrary: "SM", volume: "v.1" }),
      },
      deps,
    );
    assert.equal(handled, true);
    assert.equal(res.statusCode, 200);
    assert.equal(JSON.parse(res.body).ok, true);
  }

  assert.deepEqual(calls, [
    ["marc", "865580"],
    ["preview", "865580"],
    ["hold", { titleId: "865580", path: "", pickupLibrary: "SM", volume: "v.1" }],
  ]);
});

test("addOpacMyListItem verifies OPAC authentication before calling :addtolist", async () => {
  await clearLibrarySession();
  const realFetch = globalThis.fetch;
  let addToListCalled = false;
  let authed = false;

  globalThis.fetch = async (input) => {
    const u = String(input);
    if (u.includes("/search/detailnonmodal/")) {
      return new Response("<html></html>", {
        status: 200,
        headers: {
          "content-type": "text/html",
          "set-cookie": "JSESSIONID=ANON_OPAC; Path=/; HttpOnly",
        },
      });
    }
    if (u.includes("mylists.template.patronloginform.loginpageform")) {
      authed = true;
      return new Response(JSON.stringify({ zones: {} }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "set-cookie": "JSESSIONID=AUTH_OPAC; Path=/; HttpOnly",
        },
      });
    }
    if (u.includes("/search/mylists")) {
      if (!authed) {
        return new Response(
          `<a id="listLoginLink" href="#">登入</a>
           <form id="loginPageForm" method="post" action="/client/zh_TW/NUTC/search/mylists.template.patronloginform.loginpageform/true?">
             <input type="hidden" name="t:formdata" value="FD_LOGIN" />
             <input id="j_username" name="j_username" /><input id="j_password" name="j_password" />
           </form>`,
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }
      return new Response(
        `<ul id="myLists_lists"><li id="lists_li:0" class="selected"><a href="#">臨時清單 (1)</a></li></ul>`,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }
    if (u.includes(":addtolist")) {
      addToListCalled = true;
      return new Response(JSON.stringify({ added: ["865580"] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("", { status: 404 });
  };

  try {
    // 1. Unauthenticated caller without Server ePortal or OPAC session is rejected before :addtolist
    await assert.rejects(
      () => addOpacMyListItem({ titleId: "865580", listId: "0" }),
      (err) =>
        err?.code === "EPORTAL_LOGIN_REQUIRED" ||
        (err?.code === "LIBRARY_OPAC_LOGIN_REQUIRED" && err?.statusCode === 401),
    );
    assert.equal(addToListCalled, false);

    // 2. Logged-in OPAC caller passes pre-check and calls :addtolist cleanly
    await loginOpacPatron({ username: "S1411501046", password: "good" });
    const res = await addOpacMyListItem({ titleId: "865580", listId: "0" });
    assert.equal(addToListCalled, true);
    assert.deepEqual(res.added, ["865580"]);

    // 3. Stale/anonymous OPAC cookie still triggers /search/mylists check -> 401 before :addtolist
    authed = false;
    addToListCalled = false;
    await assert.rejects(
      () => addOpacMyListItem({ titleId: "865580", listId: "0" }),
      (err) =>
        err?.code === "EPORTAL_LOGIN_REQUIRED" ||
        (err?.code === "LIBRARY_OPAC_LOGIN_REQUIRED" && err?.statusCode === 401),
    );
    assert.equal(addToListCalled, false);
  } finally {
    globalThis.fetch = realFetch;
    await clearLibrarySession();
  }
});

test("keepLibrarySessionAlive refreshes OPAC cookies and isolates public MARC lookups", async () => {
  await clearLibrarySession();
  const realFetch = globalThis.fetch;
  let accountPings = 0;
  let marcHadCookie = false;

  globalThis.fetch = async (input, init = {}) => {
    const u = String(input);
    const cookieHdr = init?.headers?.Cookie || "";
    if (u.includes("mylists.template.patronloginform.loginpageform")) {
      return new Response(JSON.stringify({ zones: {} }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "set-cookie": "JSESSIONID=KEEPALIVE_OPAC_1; Path=/; HttpOnly",
        },
      });
    }
    if (u.includes("/search/mylists")) {
      return new Response(
        cookieHdr.includes("KEEPALIVE_OPAC")
          ? `<ul id="myLists_lists"><li id="lists_li:0" class="selected"><a href="#">臨時清單 (0)</a></li></ul>`
          : `<a id="listLoginLink" href="#">登入</a><form id="loginPageForm" action="/client/zh_TW/NUTC/search/mylists.template.patronloginform.loginpageform/true?"><input type="hidden" name="t:formdata" value="FD" /><input id="j_username" name="j_username" /><input id="j_password" name="j_password" /></form>`,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }
    if (u.includes("/search/account")) {
      accountPings += 1;
      assert.match(cookieHdr, /JSESSIONID=KEEPALIVE_OPAC_1/);
      return new Response(`<div id="checkoutsTab">已登入</div>`, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "set-cookie": "JSESSIONID=KEEPALIVE_OPAC_2; Path=/; HttpOnly",
        },
      });
    }
    if (u.includes("/search/detailnonmodal/ent:$002f$002fSD_ILS$002f0$002fSD_ILS:777001/one")) {
      marcHadCookie = Boolean(cookieHdr);
      return new Response(
        `<div class="displayElementText INITIAL_TITLE_SRCH">Public Book</div>`,
        {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "set-cookie": "JSESSIONID=ANON_CLOBBER; Path=/; HttpOnly",
          },
        },
      );
    }
    return new Response("", { status: 404 });
  };

  try {
    await loginOpacPatron({ username: "S1411501046", password: "good" });
    const status = await keepLibrarySessionAlive({ eportalValid: false });
    assert.equal(accountPings, 1);
    assert.equal(status.opacValid, true);
    assert.equal(status.refreshed, true);

    await getLibraryCatalogMarc("777001");
    assert.equal(marcHadCookie, false);
  } finally {
    globalThis.fetch = realFetch;
    await clearLibrarySession();
  }
});
