import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// Keep test sessions and caches out of the live `data/` folder.
const TEST_LIBRARY_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "nutc-primo-test-"));
process.env.LIBRARY_DATA_DIR = TEST_LIBRARY_DATA_DIR;

const {
  PRIMO_ACCOUNT_URL,
  clearPrimoGuestToken,
  isPrimoRecordId,
  parseCopyStatus,
  parsePrimoCopies,
  parsePrimoFacets,
  parsePrimoMarc,
  parsePrimoRecord,
  parsePublicationYear,
  primoDetailPath,
  primoFilterFromTag,
  primoIdFromDetailPath,
  searchPrimoCatalog,
} = await import("../src/library-primo.js");
const {
  STATIC_OPEN_TARGETS,
  __clearLibraryCachesForTests,
  getLibraryCatalogAvailability,
  getLibraryCatalogItem,
  getLibraryCatalogMarc,
  getSchoolSavedBooks,
  resolveLibraryOpenTarget,
  searchLibraryCatalog,
  searchLibraryDatabases,
} = await import("../src/library-portal.js");

test.after(() => {
  rmSync(TEST_LIBRARY_DATA_DIR, { recursive: true, force: true });
});

const ID = "991004226549710126";
const OTHER_ID = "991004256499710126";
const GUEST_JWT = `x.${Buffer.from(JSON.stringify({ exp: 4_102_444_800 })).toString("base64url")}.y`;

function makeDoc({ id = ID, title = "AI融合策略 /", holding, availability, display = {}, addata = {} } = {}) {
  return {
    pnx: {
      control: { sourcerecordid: [id] },
      display: {
        mms: [id],
        title: [title],
        creator: ["高文達拉簡 (Govindarajan, Vijay) 作$$Q高文達拉簡", "govindarajan vijay"],
        creationdate: ["2025民114"],
        ...display,
      },
      addata: { isbn: ["978-626-7678-42-8"], ...addata },
    },
    delivery: {
      holding: holding ?? [
        {
          mainLocation: "三民總館",
          subLocation: "總館-11F中文書區",
          callNumber: "312.83 0035 114 ",
          availabilityStatus: "available",
          holdId: "221",
          holKey: "HoldingResultKey [mid=221]",
        },
      ],
      availability: availability ?? ["available_in_library"],
    },
  };
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

/** Replace fetch with a fake catalog; `routes` maps a path fragment to a handler. */
async function withCatalog(routes, run) {
  const realFetch = globalThis.fetch;
  const calls = [];
  clearPrimoGuestToken();
  __clearLibraryCachesForTests();
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname !== "nutc.primo.exlibrisgroup.com") return new Response("", { status: 404 });
    calls.push({ url, init });
    if (url.pathname.endsWith("/guestJwt")) return json(GUEST_JWT);
    for (const [fragment, handler] of Object.entries(routes)) {
      if (url.pathname.includes(fragment)) return handler(url, init);
    }
    return new Response("", { status: 404 });
  };
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = realFetch;
    clearPrimoGuestToken();
    __clearLibraryCachesForTests();
  }
}

const criteria = {
  q: "",
  field: "ALL",
  scope: "ALL",
  preset: "",
  sort: "RE",
  tags: [],
  page: 1,
  pageSize: 24,
};

async function searchParamsFor(overrides) {
  return withCatalog(
    { "/pub/pnxs": () => json({ info: { total: 0 }, docs: [], facets: [] }) },
    async (calls) => {
      await searchPrimoCatalog({ ...criteria, ...overrides });
      return calls.find((c) => c.url.pathname.endsWith("/pub/pnxs")).url.searchParams;
    },
  );
}

test("record ids and detail paths accept only catalog records", () => {
  assert.equal(isPrimoRecordId(ID), true);
  assert.equal(primoIdFromDetailPath(primoDetailPath(ID)), ID);
  for (const bad of [
    "",
    "226822",
    "/client/zh_TW/NUTC/search/detailnonmodal/ent:$002f$002fSD_ILS:1/one",
    `/nde/fulldisplay?docid=alma${ID}&vid=evil`,
    `https://evil.example/nde/fulldisplay?docid=alma${ID}`,
    "/nde/fulldisplay?docid=alma../../x",
  ]) {
    assert.equal(primoIdFromDetailPath(bad), "", bad);
  }
});

test("parsePrimoRecord cleans titles, authors, years and ISBNs", () => {
  const record = parsePrimoRecord(makeDoc());
  assert.equal(record.title, "AI融合策略");
  assert.equal(record.author, "高文達拉簡 (Govindarajan, Vijay) 作");
  assert.equal(record.publisherYear, "2025");
  assert.equal(record.isbn, "9786267678428");
  assert.equal(record.callNumber, "312.83 0035 114");
  assert.equal(record.campus, "總館-11F中文書區");
  assert.match(record.officialUrl, /^https:\/\/nutc\.primo\.exlibrisgroup\.com\/nde\/fulldisplay\?/);
  assert.equal(parsePrimoRecord({}), null);
  assert.equal(parsePrimoRecord(null), null);

  assert.equal(parsePublicationYear("c2020"), "2020");
  assert.equal(parsePublicationYear("民81"), "1992");
  assert.equal(parsePublicationYear("50??"), "");
});

test("parsePrimoRecord reports on-shelf, loaned-out, online and unknown states", () => {
  const shelf = (availabilityStatus, subLocation = "A") => ({
    mainLocation: "三民總館",
    subLocation,
    callNumber: subLocation,
    availabilityStatus,
  });
  const status = (holding, availability) =>
    parsePrimoRecord(makeDoc({ holding, availability })).availabilityStatus;

  assert.equal(status([shelf("unavailable"), shelf("available", "B")], ["available_in_library"]), "available");
  assert.equal(status([shelf("unavailable")], ["unavailable"]), "unavailable");
  assert.equal(status([], ["not_restricted"]), "online");
  // The printed copy is out, but the e-book can still be read.
  assert.equal(status([shelf("unavailable")], ["unavailable", "not_restricted"]), "online");
  assert.equal(status([], []), "");
  // The call number shown belongs to a copy that is actually there.
  assert.equal(
    parsePrimoRecord(makeDoc({ holding: [shelf("unavailable"), shelf("available", "B")] })).callNumber,
    "B",
  );
});

test("parsePrimoFacets builds labelled tags that turn back into filters", () => {
  const groups = parsePrimoFacets(
    [
      { name: "topic", values: [{ value: "Artificial Intelligence", count: "336" }, { value: "a|b", count: 1 }] },
      { name: "lang", values: [{ value: "chi", count: "471" }, { value: "zxx", count: "2" }] },
      { name: "creationdate", values: [{ value: "1990" }, { value: "2027" }] },
      { name: "rtype", values: [{ value: "books", count: "9" }] },
      { name: "lds01", values: [{ value: "Sdg4 優質教育 Quality Education", count: "3" }] },
      { name: "creator", values: [{ value: "someone", count: "3" }] },
    ],
    new Date("2026-12-28T00:00:00Z"),
  );
  assert.deepEqual(groups.map((g) => g.key), ["SUBJECT", "LANGUAGE", "PUBDATE", "ITYPE", "SDGS"]);
  const byKey = Object.fromEntries(groups.map((g) => [g.key, g.items]));
  assert.deepEqual(byKey.SUBJECT.map((i) => [i.label, i.count]), [["Artificial Intelligence", 336]]);
  assert.deepEqual(byKey.LANGUAGE.map((i) => i.label), ["中文"]);
  assert.equal(byKey.SDGS[0].label, "SDG 4 優質教育");

  assert.equal(primoFilterFromTag(byKey.LANGUAGE[0].qf), "facet_lang,exact,chi");
  assert.equal(
    primoFilterFromTag(byKey.PUBDATE.at(-1).qf),
    "facet_searchcreationdate,exact,2017|,|2026",
  );
  for (const item of groups.flatMap((g) => g.items)) assert.ok(primoFilterFromTag(item.qf));
  for (const bad of ["", "EVIL\ta\tb\tc", "SUBJECT\t主題\tx|,|facet_lang,exact,eng\tx", "PUBDATE\t出版年\t2025\t2025"]) {
    assert.equal(primoFilterFromTag(bad), null, bad);
  }
});

test("parsePrimoFacets keeps only year ranges the results can contain", () => {
  const years = (from, to) =>
    parsePrimoFacets(
      [{ name: "creationdate", values: [{ value: from }, { value: to }] }],
      new Date("2026-06-01T00:00:00Z"),
    ).flatMap((g) => g.items.map((i) => i.label));
  assert.deepEqual(years("1990", "2023"), ["近 5 年", "近 10 年"]);
  assert.deepEqual(years("1950", "1980"), []);
});

test("parsePrimoCopies reads each copy, its due date and the totals", () => {
  const { copies, counts } = parsePrimoCopies({
    data: {
      itemInfo: {
        locations: [
          {
            "sub-location": "總館-11F中文書區",
            "call-number": "312.83 0035 114",
            availabilityStatement: "(2 複本, 1 可取得, 3 申請)",
            items: [
              { itemstatusname: "在架上", itembarcode: "390383", itemmaterial: "圖書", itemcategoryname: "可借閱" },
              {
                itemstatusname: "借閱中直到2027-02-22 23:59:59 CST",
                itembarcode: "390384",
                itemmaterial: "圖書",
                itemcategoryname: "限館內使用",
              },
            ],
          },
        ],
      },
    },
  });
  assert.deepEqual(counts, { totalCount: 2, availableCount: 1, holdsCount: 3 });
  assert.deepEqual(copies[0], {
    branch: "總館-11F中文書區",
    callNumber: "312.83 0035 114",
    itemType: "圖書",
    barcode: "390383",
    status: "在架上",
  });
  assert.equal(copies[1].status, "到期 2027/2/22");
  assert.equal(copies[1].itemType, "圖書 · 限館內使用");
  assert.deepEqual(parsePrimoCopies({}), { copies: [], counts: null });
  assert.equal(parseCopyStatus("處理中"), "處理中");
});

test("parsePrimoMarc splits tags, indicators and subfields", () => {
  const entries = parsePrimoMarc(
    [
      "leader\t01895nam a2200325 i 4500",
      `001\t${ID}`,
      "100\t1#$a高文達拉簡 $e作",
      "245\t10$aAI融合策略 /$c高文達拉簡",
      "999\t##$a舊系統館藏",
      "not marc",
    ].join("\n"),
  );
  assert.deepEqual(entries.map((e) => e.tag), ["LDR", "001", "100", "245"]);
  assert.deepEqual(entries[2], { tag: "100", indicators: "1 ", text: "$a 高文達拉簡 $e 作" });
});

test("searches translate fields, scopes, presets and tags into catalog filters", async () => {
  const isbn = await searchParamsFor({ q: "978-986-3470-687", field: "ISBN" });
  assert.equal(isbn.get("q"), "isbn,contains,9789863470687");

  // `;` would start a new clause in the catalog's query language.
  const text = await searchParamsFor({ q: "C++; title,contains,x", sort: "PD", page: 2 });
  assert.equal(text.get("q"), "any,contains,C++ title,contains,x");
  assert.equal(text.get("sort"), "date_d");
  assert.equal(text.get("offset"), "24");
  assert.equal(text.get("qExclude"), "");

  const books = await searchParamsFor({
    q: "Python",
    scope: "BOOK",
    tags: ["LANGUAGE\t語言\tchi\t中文"],
  });
  assert.deepEqual(books.get("qInclude").split("|,|"), [
    "facet_rtype,exact,books",
    "facet_tlevel,exact,available_p",
    "facet_lang,exact,chi",
  ]);

  const journals = await searchParamsFor({ q: "天下", field: "JOURNAL" });
  assert.equal(journals.get("q"), "title,contains,天下");
  assert.equal(journals.get("qInclude"), "facet_rtype,exact,journals");

  const fresh = await searchParamsFor({ preset: "MSNEW", q: "ignored" });
  assert.equal(fresh.get("q"), "title,begins_with,");
  assert.match(fresh.get("qInclude"), /^facet_newrecords,exact,30 days back\|,\|facet_library,exact,/);

  const everything = await searchParamsFor({});
  assert.equal(everything.get("q"), "title,begins_with,");
  assert.match(everything.get("qExclude"), /journals/);
});

test("paging stops where signed-out visitors are refused, and says so", async () => {
  for (const [pageSize, lastPage] of [[12, 40], [24, 20], [36, 13], [48, 10]]) {
    await withCatalog(
      { "/pub/pnxs": () => json({ info: { total: 1911 }, docs: [makeDoc()], facets: [] }) },
      async (calls) => {
        const result = await searchPrimoCatalog({ ...criteria, q: "Python", page: 999, pageSize });
        const { searchParams } = calls.at(-1).url;
        assert.ok(Number(searchParams.get("offset")) + pageSize <= 480);
        assert.equal(result.page, lastPage);
        assert.equal(result.totalPages, lastPage);
        assert.equal(result.totalResults, 1911);
        assert.equal(result.truncated, true);
      },
    );
  }
});

test("a rejected guest token is replaced once, then reported", async () => {
  let attempts = 0;
  await withCatalog(
    {
      "/pub/pnxs": () => {
        attempts += 1;
        return attempts === 1 ? json({}, 401) : json({ info: { total: 1 }, docs: [makeDoc()] });
      },
    },
    async (calls) => {
      const result = await searchPrimoCatalog({ ...criteria, q: "x" });
      assert.equal(result.items.length, 1);
      assert.equal(calls.filter((c) => c.url.pathname.endsWith("/guestJwt")).length, 2);
      assert.equal(calls.at(-1).init.headers.Authorization, `Bearer ${GUEST_JWT}`);
    },
  );
  await withCatalog({ "/pub/pnxs": () => json({}, 401) }, async (calls) => {
    await assert.rejects(
      () => searchPrimoCatalog({ ...criteria, q: "x" }),
      (err) => err.code === "LIBRARY_CATALOG_UNAVAILABLE" && err.statusCode === 502,
    );
    assert.equal(calls.filter((c) => c.url.pathname.endsWith("/pub/pnxs")).length, 2);
  });
});

test("searchLibraryCatalog adds covers, caches results and fills late filters in", async (t) => {
  let searches = 0;
  await withCatalog(
    {
      "/pub/pnxs": () => {
        searches += 1;
        return json({
          info: { total: 1 },
          docs: [makeDoc()],
          facets: searches === 1 ? [] : [{ name: "lang", values: [{ value: "chi", count: "1" }] }],
        });
      },
    },
    async () => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const query = { q: "AI融合策略", scope: "SM" };
      const first = await searchLibraryCatalog(query);
      assert.equal(first.items[0].id, ID);
      assert.equal(first.items[0].availabilityStatus, "available");
      assert.match(first.items[0].coverProxyUrl, /^\/api\/library\/cover\?isbn=9786267678428/);
      assert.equal(first.facetsPending, true);

      t.mock.timers.tick(1_500);
      t.mock.timers.reset();
      for (let i = 0; i < 50 && first.facetsPending; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }

      const second = await searchLibraryCatalog(query);
      assert.equal(second.facetsPending, false);
      assert.deepEqual(second.facets.map((g) => g.key), ["LANGUAGE"]);
      assert.equal(searches, 2, "the repeat search must come from the cache");
    },
  );
});

test("getLibraryCatalogAvailability asks once for all ids and ignores other hits", async () => {
  await withCatalog(
    {
      "/pub/pnxs": () =>
        json({
          info: { total: 3 },
          docs: [
            makeDoc(),
            makeDoc({ id: OTHER_ID, holding: [{ availabilityStatus: "unavailable" }], availability: ["unavailable"] }),
            makeDoc({ id: "991000000000000126" }),
          ],
        }),
    },
    async (calls) => {
      const { items } = await getLibraryCatalogAvailability(`${ID},${OTHER_ID}`);
      assert.deepEqual(items, {
        [ID]: { availabilityStatus: "available" },
        [OTHER_ID]: { availabilityStatus: "unavailable" },
      });
      const searches = calls.filter((c) => c.url.pathname.endsWith("/pub/pnxs"));
      assert.equal(searches.length, 1);
      assert.equal(searches[0].url.searchParams.get("q"), `any,contains,${ID} OR ${OTHER_ID}`);
    },
  );
});

const COPIES = {
  data: {
    itemInfo: {
      locations: [
        {
          "sub-location": "總館-11F中文書區",
          "call-number": "312.83 0035 114",
          availabilityStatement: "(1 複本, 0 可取得, 0 申請)",
          items: [{ itemstatusname: "借閱中直到2027-02-22 23:59:59 CST", itembarcode: "390384" }],
        },
      ],
    },
  },
};

test("getLibraryCatalogItem combines the record with its copies", async () => {
  await withCatalog(
    {
      "/pub/pnxs/L/": () =>
        json(makeDoc({ display: { publisher: ["商業周刊"], subject: ["人工智慧", "人工智慧"], language: ["chi"] } })),
      "/pub/getPhysicalService/": () => json({ physicalServiceId: "1640292070010126" }),
      "/priv/ILSServices/holdings/1640292070010126": () => json(COPIES),
    },
    async (calls) => {
      const item = await getLibraryCatalogItem(primoDetailPath(ID));
      assert.equal(item.publisherYear, "商業周刊, 2025");
      assert.equal(item.language, "中文");
      assert.deepEqual(item.subjects, ["人工智慧"]);
      assert.deepEqual(item.availability, { totalCount: 1, availableCount: 0, holdsCount: 0 });
      assert.equal(item.holdings[0].status, "到期 2027/2/22");

      const post = calls.find((c) => c.init.method === "POST");
      const body = JSON.parse(post.init.body);
      assert.equal(body.filters.holid, "221");
      assert.equal(body.filters.ilsRecordList[0].recordId, ID);
    },
  );
});

test("getLibraryCatalogItem still opens when copy details fail, without guessing counts", async () => {
  await withCatalog(
    {
      "/pub/pnxs/L/": () => json(makeDoc()),
      "/pub/getPhysicalService/": () => json({}, 500),
    },
    async () => {
      const item = await getLibraryCatalogItem(primoDetailPath(ID));
      assert.equal(item.availability, null);
      assert.deepEqual(item.holdings, [
        {
          branch: "總館-11F中文書區",
          callNumber: "312.83 0035 114",
          itemType: "",
          barcode: "",
          status: "在架上",
        },
      ]);
    },
  );
});

test("getLibraryCatalogItem and MARC reject bad ids and report missing records", async () => {
  const invalid = (err) => err?.code === "LIBRARY_INVALID_PARAM" && err?.statusCode === 400;
  await assert.rejects(() => getLibraryCatalogItem("https://evil.example/"), invalid);
  await assert.rejects(() => getLibraryCatalogMarc("226822"), invalid);
  await withCatalog(
    {
      "/pub/pnxs/L/": () => json({ docs: [] }),
      "/pub/sourceRecord": () => new Response("245\t10$a測試書"),
    },
    async () => {
      await assert.rejects(
        () => getLibraryCatalogItem(primoDetailPath(ID)),
        (err) => err?.code === "LIBRARY_NOT_FOUND" && err?.statusCode === 404,
      );
      const marc = await getLibraryCatalogMarc(ID);
      assert.deepEqual(marc.entries, [{ tag: "245", indicators: "10", text: "$a 測試書" }]);
    },
  );
});

test("fixed links open the school's current pages", async () => {
  assert.equal(await resolveLibraryOpenTarget("account"), PRIMO_ACCOUNT_URL);
  assert.match(PRIMO_ACCOUNT_URL, /^https:\/\/nutc\.primo\.exlibrisgroup\.com\/nde\/login\?/);
  assert.match(await resolveLibraryOpenTarget("room-site"), /^https:\/\/libap\.nutc\.edu\.tw\/OrderRoom2026\//);
  for (const key of ["databases", "ejournals", "recommend"]) {
    assert.match(await resolveLibraryOpenTarget(key), /^https:\/\/nutc\.primo\.exlibrisgroup\.com\/nde\//);
  }
  for (const gone of ["opac", "carrel", "endnote", "reset-pin", "constructor", "database-12"]) {
    await assert.rejects(
      () => resolveLibraryOpenTarget(gone),
      (err) => err?.code === "LIBRARY_INVALID_PARAM",
    );
  }
});

const databaseDoc = (id, name, extra = {}) => ({
  pnx: { control: { recordid: [`alma${id}`] }, display: { title: [name], ...extra.display } },
  delivery: { link: extra.links || [] },
});

test("databases are listed by category, filtered by keyword and cached", async () => {
  const docs = Array.from({ length: 51 }, (_, i) =>
    databaseDoc(`9910000000${String(10 + i)}710126`, `資料庫 ${i}`),
  );
  docs[0] = databaseDoc(ID, "IEEE Xplore", {
    display: { publisher: ["IEEE"], description: ["電機期刊"] },
    links: [
      { displayLabel: "使用手冊", linkURL: "https://elib.nutc.edu.tw/guide.pdf" },
      { displayLabel: "bad", linkURL: "javascript:alert(1)" },
    ],
  });
  await withCatalog(
    {
      "/pub/pnxs": (url) => {
        const offset = Number(url.searchParams.get("offset"));
        return json({ info: { total: docs.length }, docs: docs.slice(offset, offset + 50) });
      },
    },
    async (calls) => {
      const all = await searchLibraryDatabases({ category: "英文" });
      assert.equal(all.count, 51);
      const searches = () => calls.filter(({ url }) => url.pathname.endsWith("/pub/pnxs"));
      assert.equal(searches().length, 2);
      assert.equal(searches()[0].url.searchParams.get("databases"), "category,語文─英文");

      const found = await searchLibraryDatabases({ category: "英文", q: "期刊 ieee" });
      assert.deepEqual(found.items, [
        {
          id: ID,
          name: "IEEE Xplore",
          publisher: "IEEE",
          description: "電機期刊",
          openPath: `/library/open/database-${ID}`,
          guides: [{ label: "使用手冊", url: "https://elib.nutc.edu.tw/guide.pdf" }],
        },
      ]);
      assert.equal(searches().length, 2, "a keyword must not ask the school again");
      await assert.rejects(
        () => searchLibraryDatabases({ category: "constructor" }),
        (err) => err?.code === "LIBRARY_INVALID_PARAM",
      );
    },
  );
});

test("a database opens the catalog's own fresh link, or its record when there is none", async () => {
  let serviceUrl = "/view/action/uresolver.do?operation=resolveService&package_service_id=1";
  await withCatalog(
    { "/pub/edelivery/": () => json({ electronicServices: [{ serviceUrl }] }) },
    async () => {
      assert.equal(
        await resolveLibraryOpenTarget(`database-${ID}`),
        `https://nutc.primo.exlibrisgroup.com${serviceUrl}`,
      );
      serviceUrl = "https://elsewhere.example/view/action/uresolver.do";
      const fallback = new URL(await resolveLibraryOpenTarget(`database-${ID}`));
      assert.equal(fallback.origin, "https://nutc.primo.exlibrisgroup.com");
      assert.match(fallback.search, new RegExp(ID));
    },
  );
});

test("books saved on the school's catalog become ordinary items, and missing ones are counted", async () => {
  await withCatalog(
    { "/pub/pnxs/L/": (url) => (url.pathname.endsWith(ID) ? json(makeDoc()) : json({}, 404)) },
    async () => {
      const saved = await getSchoolSavedBooks(async () => ({ ids: [ID, OTHER_ID], skipped: 1 }));
      assert.deepEqual(saved.items.map((item) => item.id), [ID]);
      assert.equal(saved.skipped, 2);
    },
  );
});

test("the library page uses only the new systems, and asks before every change", async () => {
  const js = await readFile(new URL("../public/library.js", import.meta.url), "utf8");
  assert.doesNotMatch(js, /\/api\/library\/(?:opac|overview)|\/go\/library|sirsidynix|library\.nutc\.edu\.tw/);
  assert.match(js, /\["room-site", "空間預約系統"/);
  assert.match(js, /data\.truncated/);
  // Books saved from the retired catalog lead to a fresh search, not a dead link.
  assert.match(js, /const retired = !RECORD_ID\.test\(item\.id\);/);
  // Every tile leads to one of this site's pages or to a known school page.
  const pages = [...js.match(/const NAV = \[([\s\S]*?)\];/)[1].matchAll(/\["([\w-]+)"/g)].map((m) => m[1]);
  const tiles = [...js.matchAll(/renderServiceGrid\(\[([\s\S]*?)\]\)/g)]
    .flatMap((grid) => [...grid[1].matchAll(/\["([\w-]+)",/g)].map((m) => m[1]));
  assert.ok(tiles.length >= 8);
  for (const key of tiles) {
    assert.notEqual(pages.includes(key), Object.hasOwn(STATIC_OPEN_TARGETS, key), key);
  }
  // Each change is sent from exactly one place: the confirm step.
  for (const call of [
    /postAccount\("\/renew", \{ id/g,
    /postAccount\("\/renew", \{ all/g,
    /postAccount\("\/requests\/cancel"/g,
    /postAccount\("\/holds"/g,
    /postJson\("\/api\/library\/rooms\/book"/g,
    /postJson\("\/api\/library\/rooms\/cancel"/g,
  ]) {
    assert.equal(js.match(call)?.length, 1, String(call));
  }
});
