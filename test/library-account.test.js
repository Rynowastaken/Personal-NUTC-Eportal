import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  LIBRARY_LOGIN_URL,
  createLibraryAccount,
  handleLibraryAccountRequest,
  parseFines,
  parseIlsDate,
  parseLoans,
  parseNotices,
  parseRequests,
  readPatronToken,
  withLoginDomain,
} from "../src/library-account.js";

const root = mkdtempSync(path.join(os.tmpdir(), "nutc-library-account-"));
test.after(() => rmSync(root, { recursive: true, force: true }));
let profileCount = 0;
const newProfileDir = () => path.join(root, `profile-${++profileCount}`);

const MICROSOFT = "https://login.microsoftonline.com/tenant/saml2";
const CATALOG = "https://nutc.primo.exlibrisgroup.com/nde/account/overview";
const PASSWORD = "correct horse battery";

function makePass({ group = "STUDENT", hours = 24, id = "a" } = {}) {
  const claims = { userName: "patron", userGroup: group, jti: id, exp: Math.floor(Date.now() / 1000) + hours * 3600 };
  return `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
}

const step = (overrides) => ({
  heading: "登入",
  alerts: [],
  details: [],
  displayNumber: "",
  staySignedIn: false,
  fields: [],
  choices: [{ key: "choice-0", label: "下一步", primary: true }],
  ...overrides,
});
const EMAIL = step({ fields: [{ key: "field-0", kind: "email", label: "電子郵件" }] });
const PASSWORD_STEP = step({
  heading: "輸入密碼",
  fields: [{ key: "field-0", kind: "password", label: "密碼" }],
  choices: [
    { key: "choice-0", label: "上一頁", primary: false },
    { key: "choice-1", label: "登入", primary: true },
  ],
});
const STAY = step({
  heading: "保持登入?",
  staySignedIn: true,
  choices: [
    { key: "choice-0", label: "否", primary: false },
    { key: "choice-1", label: "是", primary: true },
  ],
});

/** A stand-in for Chromium: `onOpen` and `onClick` move it between pages. */
function fakeBrowser({ onOpen, onClick = () => {} }) {
  const browser = { opened: 0, closed: 0, typed: [], clicked: [] };
  browser.openContext = async () => {
    browser.opened += 1;
    const page = {
      address: "about:blank",
      step: null,
      token: "",
      show(address, { step: next = null, token = "" } = {}) {
        Object.assign(page, { address, step: next, token });
      },
      url: () => page.address,
      goto: async (url) => {
        assert.equal(url, LIBRARY_LOGIN_URL);
        await onOpen(page, browser);
      },
      evaluate: async (fn) =>
        fn.name === "readStoredTokenInPage" ? page.token : structuredClone(page.step),
      locator: (selector) => {
        const key = selector.match(/="([^"]+)"/)[1];
        return {
          fill: async (value) => browser.typed.push([page.step.heading, key, value]),
          setChecked: async (value) => browser.typed.push([page.step.heading, key, value]),
          click: async () => {
            browser.clicked.push([page.step.heading, key]);
            await onClick(page, key, browser);
          },
        };
      },
    };
    return {
      pages: () => [page],
      close: async () => {
        browser.closed += 1;
      },
    };
  };
  return browser;
}

const signedIn = (page, _browser) => page.show(CATALOG, { token: makePass() });
const timing = { poll: 2, promptSettle: 10, refresh: 400, action: 400, settle: 8, catalog: 60 };

const reply = (data, extra = {}) =>
  new Response(JSON.stringify({ status: "ok", "reply-text": "ok", data, ...extra }));
const rejected = () => reply(null, { status: "failed", "reply-text": "The patron ID is invalid" });
const LOANS = { loans: { loan: [{ title: "書", duedate: "20270222", duehour: "2359" }] } };
const okFetch = async (url) => reply(url.includes("/loans?") ? LOANS : {});

async function waitFor(check) {
  for (let i = 0; i < 400; i += 1) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  throw new Error("condition not met in time");
}

async function connect(account) {
  const { token } = account.startLogin();
  await waitFor(async () => (await account.getLoginState(token)).phase === "complete");
}

test("only a signed-in, unexpired catalog pass counts", () => {
  assert.ok(readPatronToken(`"${makePass()}"`));
  for (const bad of [makePass({ group: "GUEST" }), makePass({ hours: -1 }), "", "a.b.c", "nonsense", null]) {
    assert.equal(readPatronToken(bad), null);
  }
});

test("loans are parsed, sorted and measured against today's date in Taiwan", () => {
  // 2027-02-21 23:30 in Taipei.
  const now = Date.parse("2027-02-21T15:30:00Z");
  const loans = parseLoans(
    {
      loans: {
        loan: [
          {
            title: "晚還的書 &amp; 其他",
            author: "作者",
            duedate: "20270301",
            duehour: "2359",
            loan_status: "正常",
            mainlocationname: "三民總館",
            secondarylocationname: "11F",
            callnumber: "312.8",
            maxrenewdate: "20270401",
            mmsid: "991004226549710126",
          },
          { title: "明天到期", duedate: "20270222", duehour: "2359" },
          { title: "已逾期", duedate: "20270220" },
          { duedate: "soon" },
        ],
      },
    },
    now,
  );
  assert.deepEqual(
    loans.map((loan) => [loan.title, loan.daysLeft, loan.overdue]),
    [["已逾期", -1, true], ["明天到期", 1, false], ["晚還的書 & 其他", 8, false], ["（無題名）", null, false]],
  );
  assert.deepEqual(loans[2], {
    title: "晚還的書 & 其他",
    author: "作者",
    dueDate: "2027-03-01",
    dueTime: "23:59",
    daysLeft: 8,
    overdue: false,
    status: "正常",
    location: "三民總館 11F",
    callNumber: "312.8",
    loanDate: "",
    renewUntil: "2027-04-01",
    detailPath: "/nde/fulldisplay?docid=alma991004226549710126",
  });
  assert.deepEqual(parseLoans({}), []);
  assert.equal(parseIlsDate("22/02/2027"), "22/02/2027");
});

test("requests, fines and notices tolerate missing groups and odd shapes", () => {
  const requests = parseRequests({
    holds: { hold: [{ title: "A", holdstatus: "已到館", available: "Y", pickuplocationname: "三民總館", endholddate: "20270105" }] },
    ills: { ill: { title: "B", requeststatus: "處理中" } },
    acqs: { acq: [] },
  });
  assert.deepEqual(
    requests.map((r) => [r.type, r.title, r.status, r.ready, r.pickup, r.pickupBy]),
    [["預約", "A", "已到館", true, "三民總館", "2027-01-05"], ["館際合作", "B", "處理中", false, "", ""]],
  );
  assert.deepEqual(parseFines({ fines: { fine: [{ finesum: "30.00 TWD", finedate: "20270101", type: "逾期" }] } }), [
    { title: "", description: "逾期", status: "", date: "2027-01-01", amount: "30.00 TWD" },
  ]);
  assert.deepEqual(parseFines({}), []);
  assert.deepEqual(parseNotices({ blocksmessages: { blockmessage: ["停權", { text: "請歸還" }, {}] } }), ["停權", "請歸還"]);
});

test("without a connected account nothing is opened or requested", async () => {
  const browser = fakeBrowser({ onOpen: signedIn });
  const account = createLibraryAccount({
    profileDir: newProfileDir(),
    openContext: browser.openContext,
    fetchFn: () => assert.fail("must not call the school"),
    timing,
  });
  assert.deepEqual(await account.getOverview({ refresh: true }), { connected: false, expired: false });
  assert.equal(browser.opened, 0);
});

test("the sign-in window walks through Microsoft's steps and never saves the password", async () => {
  const profileDir = newProfileDir();
  let wrongTries = 0;
  const browser = fakeBrowser({
    onOpen: (page) => page.show(MICROSOFT, { step: EMAIL }),
    onClick: (page, key, seen) => {
      if (page.step.heading === "登入") page.show(MICROSOFT, { step: PASSWORD_STEP });
      else if (page.step.heading === "保持登入?") page.show(CATALOG, { token: makePass() });
      else if (key === "choice-0") page.show(MICROSOFT, { step: EMAIL });
      else if (seen.typed.at(-1)[2] !== PASSWORD) {
        wrongTries += 1;
        page.show(MICROSOFT, { step: { ...PASSWORD_STEP, alerts: ["密碼不正確"] } });
      } else page.show(MICROSOFT, { step: STAY });
    },
  });
  const account = createLibraryAccount({ profileDir, openContext: browser.openContext, fetchFn: okFetch, timing });
  const { token } = account.startLogin();

  let state = await waitFor(async () => {
    const next = await account.getLoginState(token);
    return next.phase === "ready" && next;
  });
  assert.equal(state.step.kind, "email");
  const emailStep = state.step.stepId;

  state = await account.applyLoginAction(token, { stepId: emailStep, fields: { "field-0": " s0000 ", evil: "x" } });
  assert.deepEqual(browser.typed, [["登入", "field-0", "s0000@ad1.nutc.edu.tw"]]);
  assert.equal(state.step.kind, "password");

  // A late click meant for the previous page must not type into this one.
  const typedBefore = browser.typed.length;
  state = await account.applyLoginAction(token, { stepId: emailStep, fields: { "field-0": "me@example.test" } });
  assert.equal(state.step.kind, "password");
  assert.equal(browser.typed.length, typedBefore);

  state = await account.applyLoginAction(token, { stepId: state.step.stepId, fields: { "field-0": "nope" } });
  assert.deepEqual(state.step.alerts, ["密碼不正確"]);
  assert.equal(wrongTries, 1);

  state = await account.applyLoginAction(token, { stepId: state.step.stepId, fields: { "field-0": PASSWORD } });
  assert.equal(state.step.kind, "stay");
  assert.equal(browser.typed.at(-1)[2], PASSWORD, "only the account gets the domain");
  assert.doesNotMatch(JSON.stringify(state), new RegExp(PASSWORD));

  state = await account.applyLoginAction(token, { stepId: state.step.stepId, choice: "choice-1" });
  assert.deepEqual(state, { phase: "complete" });
  await waitFor(() => browser.closed === 1);

  const saved = readdirSync(profileDir);
  assert.deepEqual(saved, ["nutc-library-account.json"]);
  const marker = readFileSync(path.join(profileDir, saved[0]), "utf8");
  assert.deepEqual(Object.keys(JSON.parse(marker)).sort(), ["connectedAt", "expired", "signedInAt"]);

  const overview = await account.getOverview();
  assert.equal(overview.connected, true);
  assert.equal(overview.loans[0].dueDate, "2027-02-22");
  assert.equal(browser.opened, 1, "the pass from the login must be reused");
});

test("the school domain is added only when none was typed", () => {
  assert.equal(withLoginDomain("s0000"), "s0000@ad1.nutc.edu.tw");
  assert.equal(withLoginDomain(" me@example.test "), "me@example.test");
  assert.equal(withLoginDomain("  "), "");
  assert.equal(withLoginDomain(undefined), "");
});

test("a step that is still changing is not shown as the next one", async () => {
  const browser = fakeBrowser({
    onOpen: (page) => page.show(MICROSOFT, { step: EMAIL }),
    onClick: (page) => {
      // Button disabled, then an animation frame, then the actual answer.
      page.show(MICROSOFT, { step: { ...EMAIL, choices: [] } });
      setTimeout(() => page.show(MICROSOFT, { step: { ...EMAIL, heading: "登入中" } }), 12);
      setTimeout(() => page.show(MICROSOFT, { step: { ...EMAIL, alerts: ["使用者名稱不正確"] } }), 13);
    },
  });
  const account = createLibraryAccount({ profileDir: newProfileDir(), openContext: browser.openContext, timing });
  const { token } = account.startLogin();
  const state = await waitFor(async () => {
    const next = await account.getLoginState(token);
    return next.phase === "ready" && next;
  });
  const answer = await account.applyLoginAction(token, { stepId: state.step.stepId, fields: { "field-0": "x" } });
  assert.equal(answer.phase, "ready");
  assert.deepEqual(answer.step.alerts, ["使用者名稱不正確"]);
  await account.shutdown();
});

test("a pressed Back button does not submit what was typed", async () => {
  const browser = fakeBrowser({
    onOpen: (page) => page.show(MICROSOFT, { step: PASSWORD_STEP }),
    onClick: (page) => page.show(MICROSOFT, { step: EMAIL }),
  });
  const account = createLibraryAccount({ profileDir: newProfileDir(), openContext: browser.openContext, timing });
  const { token } = account.startLogin();
  const state = await waitFor(async () => {
    const next = await account.getLoginState(token);
    return next.phase === "ready" && next;
  });
  await account.applyLoginAction(token, {
    stepId: state.step.stepId,
    choice: "choice-0",
    fields: { "field-0": PASSWORD },
  });
  assert.deepEqual(browser.typed, []);
  assert.deepEqual(browser.clicked, [["輸入密碼", "choice-0"]]);
  await account.shutdown();
});

test("pages outside the school's login are refused, and a refused patron is explained", async () => {
  const run = async (address, code) => {
    const browser = fakeBrowser({ onOpen: (page) => page.show(address, { step: EMAIL }) });
    const profileDir = newProfileDir();
    const account = createLibraryAccount({ profileDir, openContext: browser.openContext, timing });
    const { token } = account.startLogin();
    await assert.rejects(
      () => waitFor(async () => (await account.getLoginState(token)).phase === "ready"),
      (error) => error.code === code,
    );
    await waitFor(() => browser.closed === 1);
    assert.deepEqual(await account.getOverview(), { connected: false, expired: false });
  };
  await run("https://mysignins.microsoft.com/register", "LIBRARY_LOGIN_UNSUPPORTED");
  await run("https://login.microsoftonline.com.evil.example/", "LIBRARY_LOGIN_UNSUPPORTED");
  await run("https://nutc.primo.exlibrisgroup.com/nde/login", "LIBRARY_LOGIN_NOT_ACCEPTED");
});

test("only the newest sign-in window's token works", async () => {
  const browser = fakeBrowser({ onOpen: (page) => page.show(MICROSOFT, { step: EMAIL }) });
  const account = createLibraryAccount({ profileDir: newProfileDir(), openContext: browser.openContext, timing });
  const gone = (error) => error.code === "LIBRARY_LOGIN_CLOSED" && error.statusCode === 410;
  await assert.rejects(() => account.getLoginState("anything"), gone);
  const first = account.startLogin();
  const second = account.startLogin();
  await assert.rejects(() => account.getLoginState(first.token), gone);
  await assert.rejects(() => account.applyLoginAction("", {}), gone);
  await waitFor(async () => (await account.getLoginState(second.token)).phase === "ready");
  await account.stopLogin(second.token);
  await assert.rejects(() => account.getLoginState(second.token), gone);
  await waitFor(() => browser.closed === browser.opened);
});

test("a rejected pass is renewed once without the person", async () => {
  const browser = fakeBrowser({ onOpen: signedIn });
  let rejecting = false;
  let calls = 0;
  const fetchFn = async (url, init) => {
    calls += 1;
    assert.match(init.headers.Authorization, /^Bearer h\./);
    assert.match(url, /^https:\/\/nutc\.primo\.exlibrisgroup\.com\/primaws\/rest\/priv\/myaccount\//);
    assert.equal(init.method, undefined, "account access is read-only");
    return rejecting && browser.opened < 2 ? rejected() : okFetch(url);
  };
  const account = createLibraryAccount({ profileDir: newProfileDir(), openContext: browser.openContext, fetchFn, timing });
  await connect(account);
  rejecting = true;
  const [one, two] = await Promise.all([account.getOverview(), account.getOverview()]);
  assert.equal(one.loans.length, 1);
  assert.equal(one, two, "simultaneous visits share one request");
  assert.equal(browser.opened, 2);
  assert.equal(calls, 8);
});

test("an account the catalog keeps refusing gives an error instead of looping", async () => {
  const browser = fakeBrowser({ onOpen: signedIn });
  const account = createLibraryAccount({
    profileDir: newProfileDir(),
    openContext: browser.openContext,
    fetchFn: async () => rejected(),
    timing,
  });
  await connect(account);
  await assert.rejects(() => account.getOverview(), (error) => error.code === "LIBRARY_ACCOUNT_REJECTED");
  assert.equal(browser.opened, 2);
});

test("after a restart the saved login is used, and a forgotten one asks to reconnect", async () => {
  const profileDir = newProfileDir();
  const first = fakeBrowser({ onOpen: signedIn });
  await connect(createLibraryAccount({ profileDir, openContext: first.openContext, timing }));

  const again = fakeBrowser({ onOpen: signedIn });
  const restarted = createLibraryAccount({ profileDir, openContext: again.openContext, fetchFn: okFetch, timing });
  assert.equal((await restarted.getOverview()).loans.length, 1);
  assert.equal(again.opened, 1);

  const prompting = fakeBrowser({ onOpen: (page) => page.show(MICROSOFT, { step: EMAIL }) });
  const forgotten = createLibraryAccount({ profileDir, openContext: prompting.openContext, fetchFn: okFetch, timing });
  assert.deepEqual(await forgotten.getOverview(), { connected: true, expired: true });
  assert.deepEqual(await forgotten.getOverview({ refresh: true }), { connected: true, expired: true });
  assert.equal(prompting.opened, 1, "an expired login must not start Chromium on every visit");
});

test("a slow school login is reported without dropping the saved account", async () => {
  const profileDir = newProfileDir();
  await connect(createLibraryAccount({ profileDir, openContext: fakeBrowser({ onOpen: signedIn }).openContext, timing }));
  const stuck = fakeBrowser({ onOpen: (page) => page.show(CATALOG) });
  const account = createLibraryAccount({
    profileDir,
    openContext: stuck.openContext,
    timing: { ...timing, refresh: 30 },
  });
  await assert.rejects(() => account.getOverview(), (error) => error.code === "LIBRARY_ACCOUNT_TIMEOUT");
  assert.equal(JSON.parse(readFileSync(path.join(profileDir, "nutc-library-account.json"), "utf8")).expired, false);
});

test("one failing section does not hide the others", async () => {
  const account = createLibraryAccount({
    profileDir: newProfileDir(),
    openContext: fakeBrowser({ onOpen: signedIn }).openContext,
    fetchFn: async (url) => (url.includes("/fines?") ? new Response("", { status: 500 }) : okFetch(url)),
    timing,
  });
  await connect(account);
  const overview = await account.getOverview();
  assert.equal(overview.loans.length, 1);
  assert.deepEqual(Object.keys(overview.sectionErrors), ["fines"]);
});

test("disconnecting deletes the saved login even while data is loading", async () => {
  const profileDir = newProfileDir();
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const account = createLibraryAccount({
    profileDir,
    openContext: fakeBrowser({ onOpen: signedIn }).openContext,
    fetchFn: async (url) => {
      await held;
      return okFetch(url);
    },
    timing,
  });
  await connect(account);
  const loading = account.getOverview();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(await account.disconnect(), { connected: false, expired: false });
  release();
  await loading;
  assert.equal(existsSync(profileDir), false);
  assert.deepEqual(await account.getOverview(), { connected: false, expired: false });
});

test("account routes need JSON for changes and keep unexpected errors private", async () => {
  const calls = [];
  const account = {
    getOverview: async (options) => (calls.push(["overview", options]), { connected: false }),
    startLogin: () => ({ token: "t" }),
    getLoginState: async (token) => (calls.push(["state", token]), { phase: "loading" }),
    applyLoginAction: async () => {
      throw new Error("secret detail");
    },
    disconnect: async () => (calls.push(["disconnect"]), {}),
  };
  const request = async (method, target, headers = {}) => {
    const out = {};
    out.handled = await handleLibraryAccountRequest(
      { method, headers },
      {},
      new URL(`http://localhost${target}`),
      {
        sendJson: (_res, status, body) => Object.assign(out, { status, body }),
        sendError: (_res, status, message, code) => Object.assign(out, { status, message, code }),
        readJsonBody: async () => ({}),
      },
      account,
    );
    return out;
  };
  const asJson = { "content-type": "application/json" };

  assert.equal((await request("GET", "/api/library/account?refresh=1")).status, 200);
  await request("GET", "/api/library/account/login", { authorization: "Bearer abc" });
  assert.deepEqual(calls, [["overview", { refresh: true }], ["state", "abc"]]);

  assert.equal((await request("POST", "/api/library/account/disconnect")).status, 415);
  assert.equal(calls.length, 2, "a request without JSON must not disconnect the account");
  assert.equal((await request("POST", "/api/library/account/disconnect", asJson)).status, 200);

  const failed = await request("POST", "/api/library/account/login/action", asJson);
  assert.equal(failed.status, 500);
  assert.doesNotMatch(failed.message, /secret/);

  assert.equal((await request("GET", "/api/library/account/disconnect")).handled, false);
  assert.equal((await request("GET", "/api/library/accounts")).handled, false);
});

test("the saved login stays out of Git and closes with the server", async () => {
  const [ignore, server, page] = await Promise.all(
    ["../.gitignore", "../server.js", "../public/library.js"].map((file) =>
      readFile(new URL(file, import.meta.url), "utf8"),
    ),
  );
  assert.match(ignore, /^\.library-profile\/$/m);
  assert.equal(server.match(/shutdownLibraryAccount\(\)/g).length, 3);
  assert.match(server, /handleLibraryAccountRequest\(req, res, url/);
  // Loans must not be written to the browser's storage.
  const snapshot = page.slice(page.indexOf("sessionStorage.setItem("), page.indexOf("sessionStorage.setItem(") + 700);
  assert.doesNotMatch(snapshot, /account/i);
});
