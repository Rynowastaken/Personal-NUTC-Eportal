import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import {
  createLibrarySite,
  handleLibrarySiteRequest,
  judgeFeedback,
  parseCarrelBookings,
  parseEndnoteDownloads,
  parseRoomCalendar,
  readFeedback,
  readForm,
} from "../src/library-site.js";

// Every name here is invented; the real calendars carry students' names.
const NAMES = ["測試甲", "測試乙", "測試丙", "測試丁"];
const NOW = Date.parse("2026-12-10T04:00:00Z");

const cell = (month, day, inner = "") =>
  `<td><a href="javascript:__doPostBack('Calendar1','9831')" style="color:Black" title="${month}月${day}日">${day}</a>${inner}</td>`;
const monthLinks = `
  <a href="javascript:__doPostBack('Calendar1','V9801')" style="color:#333333" title="移至上個月">&lt;</a>
  <a href="javascript:__doPostBack('Calendar1','V9862')" style="color:#333333" title="移至下個月">&gt;</a>`;
const state = '<input type="hidden" name="__VIEWSTATE" value="v1" />';
const calendarPage = (month, days) =>
  `<form>${state}<table><tr><td>${month.slice(0, 4)}年${Number(month.slice(5))}月</td></tr></table>${monthLinks}<table><tr>${days}</tr></table></form>`;

const CARREL_DAYS = [
  cell(11, 30, "<div class='status2' title='不是這個月9-13時'>1</div>"),
  cell(
    12,
    10,
    `<table><tr><td><div class='status1' title='${NAMES[0]}9-13時:備註' onclick='UpdateOrder(1)'>1</div></td>
     <td><div class='status2' title='${NAMES[1]}整天' onclick='UpdateOrder(2)'>7</div></td>
     <td><div class='status3' title='${NAMES[2]}13-17時'>2</div></td></tr></table>`,
  ),
  cell(12, 11, '<span style="color:Blue;"><BR>暫不開放</span>'),
].join("");
const TIMED_DAYS = cell(
  12,
  10,
  `<span title="${NAMES[0]}" style="color:#37D529;"><BR>13:00~17:00</span>
   <span title="${NAMES[1]}" style="color:#FF0000;"><BR>第3節~第4節</span>
   <span title="${NAMES[2]}" style="color:#3333A5;"><BR>08:00~09:00</span>
   <span title="x" style="color:#37D529;"><BR>${NAMES[3]}</span>`,
);

test("room calendars keep rooms and times, and drop every name", () => {
  const carrels = parseRoomCalendar(calendarPage("2026-12", CARREL_DAYS));
  assert.deepEqual(carrels, {
    month: "2026-12",
    previous: "V9801",
    next: "V9862",
    days: [
      {
        date: "2026-12-10",
        closed: false,
        bookings: [
          { room: "1", time: "9-13時", state: "pending" },
          { room: "7", time: "整天", state: "approved" },
        ],
      },
      { date: "2026-12-11", closed: true, bookings: [] },
    ],
  });
  const timed = parseRoomCalendar(calendarPage("2026-12", TIMED_DAYS));
  assert.deepEqual(timed.days[0].bookings, [
    { time: "13:00~17:00", state: "approved" },
    { time: "第3節~第4節", state: "pending" },
    // Text that is not a time could be a name, so it is not passed on.
    { time: "時段不明", state: "approved" },
  ]);
  for (const name of NAMES) assert.doesNotMatch(JSON.stringify([carrels, timed]), new RegExp(name));
  assert.equal(parseRoomCalendar("<p>維護中</p>"), null);
});

const CARREL_FORM = `<form>${state}
  <input type="radio" name="RBLType" value="教師" disabled="disabled" />
  <input type="radio" name="RBLType" value="學生" checked="checked" disabled="disabled" />
  <input name="tbName" value="測試生" /><input name="tbSID" value="s000" readonly />
  <input name="tbClassName" /><input name="tbTEL" /><input name="tbEMail" value="me@school.example" />
  <input name="tbEMail1" /><input name="tbDate1" /><input name="tbDate2" /><input name="tbDays" value="1" />
  <select name="ddlTimePeriod"><option value="1">整天</option><option value="2" selected>9時-13時</option><option value="3">13時-17時</option></select>
  <select name="ddlRoom"><option value="1">研究小間10F-1</option><option value="2">研究小間10F-2</option></select>
  <input type="file" name="File1" /><input type="submit" name="btnOrder" value="確定預約" />
  <script>function check(){ alert("請填寫系所"); }</script></form>`;
const MEMBERS = Array.from({ length: 20 }, (_, i) => `<input name="txbSID${i + 1}"/><input name="txbSName${i + 1}"/>`).join("");
const hours = Array.from({ length: 14 }, (_, i) => `<option>${i + 8}</option>`).join("");
const minutes = [0, 10, 20, 30, 40, 50].map((n) => `<option>${n}</option>`).join("");
const DISCUSSION_FORM = `<form>${state}
  <input name="tbName" value="測試生"/><input name="tbSID" value="s000"/><input name="tbEMail" value="me@school.example"/>
  <input name="tbClassName"/><input name="tbNOP"/><input name="tbTEL"/><input name="tbName1"/><input name="tbSID1"/>
  <input name="tbTEL1"/><input name="tbEMail1"/><textarea name="tbMemo"></textarea><input name="tbDate"/>${MEMBERS}
  <select name="ddlRoom"><option value="1">10樓團體討論室</option></select>
  <select name="ddlHour1">${hours}</select><select name="ddlMinute1">${minutes}</select>
  <select name="ddlHour2">${hours}</select><select name="ddlMinute2">${minutes}</select></form>`;
const recordsPage = (ids) => `<form>${state}<input type="hidden" name="CancelID" value="" />
  <span id="lbMsg">取消申請只能取消明天以後的申請紀錄</span>
  <table><tr><th>研究小間</th><th>日期</th><th>取消</th></tr>
  ${ids.map((id) => `<tr><td>10F-${id}</td><td>2026/12/2${id}</td><td><input type="submit" name="b${id}" value="取消" onclick="return CancelRoom(${id});" /></td></tr>`).join("")}
  </table></form>`;

test("forms are read the way a browser would send them", () => {
  const { fields, options } = readForm(CARREL_FORM);
  assert.equal(fields.get("__VIEWSTATE"), "v1");
  assert.equal(fields.get("ddlTimePeriod"), "2");
  assert.equal(options["RBLType:fixed"], "學生");
  for (const left of ["RBLType", "File1", "btnOrder"]) assert.equal(fields.has(left), false, left);
});

test("the school's reply is told apart from the form's own checks", () => {
  assert.equal(readFeedback(CARREL_FORM), "");
  assert.equal(readFeedback("<script>alert('預約成功\\n請等候審核');</script>"), "預約成功 請等候審核");
  assert.equal(readFeedback(recordsPage([])), "取消申請只能取消明天以後的申請紀錄");
  assert.equal(judgeFeedback("預約成功"), "done");
  assert.equal(judgeFeedback("預約未成功"), "refused");
  assert.equal(judgeFeedback("該時段已被預約"), "refused");
  assert.equal(judgeFeedback("您好"), "unknown");
});

test("own bookings keep the school's columns, and only cancellable ones get an id", () => {
  const html = recordsPage([1]).replace("</table>", "<tr><td>10F-3</td><td>2026/12/10</td><td></td></tr></table>");
  assert.deepEqual(
    parseCarrelBookings(html).map(({ id, details }) => [id, details.map((d) => `${d.label}=${d.value}`)]),
    [["1", ["研究小間=10F-1", "日期=2026/12/21"]], ["", ["研究小間=10F-3", "日期=2026/12/10"]]],
  );
  assert.deepEqual(parseCarrelBookings("<table><tr><td>目前沒有資料</td></tr></table>"), []);
});

/** The school's site, answered by `pages[page](form)`; every submitted form is recorded. */
function fakeSchool(pages) {
  const sent = [];
  const opened = [];
  const site = createLibrarySite({
    now: () => NOW,
    account: {
      requireConnected: async () => {},
      openSite: async (service, options = {}) => {
        opened.push([service, Boolean(options.force)]);
        return new Map([["ASP.NET_SessionId", "x"]]);
      },
    },
    fetchFn: async (address, init) => {
      const url = new URL(address);
      assert.equal(url.origin, "https://libap.nutc.edu.tw");
      const page = url.pathname.split("/").pop();
      const form = init.body ? Object.fromEntries(init.body.entries()) : null;
      if (form) sent.push({ page, form });
      const answer = await pages[page](form, url);
      return typeof answer === "string" ? new Response(answer) : answer;
    },
  });
  return { site, sent, opened };
}

test("a calendar walks to the wanted month, and an ended session signs in again once", async () => {
  let signedOut = true;
  const { site, sent, opened } = fakeSchool({
    "RoomCAL2.aspx": (form) => {
      if (signedOut) {
        signedOut = false;
        return new Response(null, { status: 302, headers: { location: "/OrderRoom2026/SpaceLogin.aspx" } });
      }
      return form ? calendarPage("2027-01", cell(1, 5)) : calendarPage("2026-12", CARREL_DAYS);
    },
  });
  const january = await site.getCalendar({ kind: "carrel", month: "2027-01" });
  assert.deepEqual(january.days, [{ date: "2027-01-05", closed: false, bookings: [] }]);
  assert.equal(opened.filter(([, force]) => force).length, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].form.__EVENTTARGET, "Calendar1");
  assert.equal(sent[0].form.__EVENTARGUMENT, "V9862");
  await site.getCalendar({ kind: "carrel", month: "2027-01" });
  assert.equal(sent.length, 1, "a recent calendar is reused");
  for (const bad of [{ kind: "constructor" }, { kind: "carrel", month: "2026-11" }, { kind: "carrel", month: "2027-04" }]) {
    await assert.rejects(() => site.getCalendar(bad), (error) => error.code === "LIBRARY_BOOKING_INVALID");
  }
});

const CARREL = {
  kind: "carrel", date: "2026-12-21", room: "1", slot: "2",
  department: "測試系", phone: "04-0000", altEmail: "alt@example.com",
};

test("a carrel booking is checked first, then submitted once with the school's own fields", async () => {
  let booked = [];
  const { site, sent } = fakeSchool({
    "OrderRoom2.aspx": (form) => {
      if (!form) return CARREL_FORM;
      booked = [1];
      return `<script>alert('預約成功');</script>${CARREL_FORM}`;
    },
    "CancelRoom2.aspx": () => recordsPage(booked),
  });
  for (const wrong of [
    { date: "2026-12-09" }, { date: "2026-02-30" }, { endDate: "2026-12-22" }, { slot: "1" }, { slot: "9" },
    { room: "8" }, { phone: " " }, { altEmail: "nope" },
  ]) {
    await assert.rejects(
      async () => site.book({ ...CARREL, ...wrong }),
      (error) => error.code === "LIBRARY_BOOKING_INVALID",
      JSON.stringify(wrong),
    );
  }
  assert.equal(sent.length, 0);

  const done = await site.book(CARREL);
  assert.equal(done.message, "預約成功");
  assert.deepEqual(done.bookings.map((booking) => booking.id), ["1"]);
  assert.equal(sent.length, 1);
  const { form } = sent[0];
  assert.equal(form.tbDate1, "12/21/2026");
  assert.equal(form.tbDays, "1");
  assert.equal(form.ddlRoom, "1");
  assert.equal(form.btnOrder, "確定預約");
  assert.equal(form.__VIEWSTATE, "v1");
});

test("refused and unclear bookings are never sent again", async () => {
  for (const [answer, code] of [
    [() => `<script>alert('該時段已被預約');</script>${CARREL_FORM}`, "LIBRARY_BOOKING_REFUSED"],
    [() => CARREL_FORM, "LIBRARY_BOOKING_UNKNOWN"],
    [() => new Response("", { status: 500 }), "LIBRARY_BOOKING_UNKNOWN"],
    [() => new Response(null, { status: 302, headers: { location: "/x" } }), "LIBRARY_BOOKING_UNKNOWN"],
    [() => Promise.reject(new Error("socket closed")), "LIBRARY_BOOKING_UNKNOWN"],
  ]) {
    const { site, sent } = fakeSchool({
      "OrderRoom2.aspx": (form) => (form ? answer() : CARREL_FORM),
      "CancelRoom2.aspx": () => recordsPage([]),
    });
    await assert.rejects(() => site.book(CARREL), (error) => error.code === code);
    assert.equal(sent.length, 1);
  }
});

test("a booking that shows up in the records counts, even without a clear reply", async () => {
  let booked = [2];
  const { site } = fakeSchool({
    "OrderRoom2.aspx": (form) => {
      if (form) booked = [2, 1];
      return CARREL_FORM;
    },
    "CancelRoom2.aspx": () => recordsPage(booked),
  });
  assert.equal((await site.book(CARREL)).ok, true);
});

test("a cancellation presses the school's own button and trusts only the list", async () => {
  let left = [1, 2];
  let works = true;
  const { site, sent } = fakeSchool({
    "CancelRoom2.aspx": (form) => {
      if (form && works) left = left.filter((id) => String(id) !== form.CancelID);
      return recordsPage(left);
    },
  });
  await assert.rejects(() => site.cancelCarrel("9"), (error) => error.statusCode === 404);
  await assert.rejects(() => site.cancelCarrel(""), (error) => error.statusCode === 404);
  assert.equal(sent.length, 0);
  const done = await site.cancelCarrel("1");
  assert.deepEqual(done.bookings.map((booking) => booking.id), ["2"]);
  assert.equal(sent[0].form.CancelID, "1");
  assert.equal(sent[0].form.b1, "取消");
  works = false;
  await assert.rejects(() => site.cancelCarrel("2"), (error) => error.code === "LIBRARY_BOOKING_UNKNOWN");
  assert.equal(sent.length, 2);
});

test("a discussion room needs enough people, another contact and at most four hours", async () => {
  const booking = {
    kind: "discussion", date: "2026-12-12", department: "測試系", phone: "04-0000", purpose: "討論",
    start: "10:00", end: "12:30",
    contact: { name: "測試乙", id: "s001", phone: "04-0001", email: "b@example.com" },
    people: Array.from({ length: 6 }, (_, i) => ({ id: `s10${i}`, name: `組員${i}` })),
  };
  const { site, sent } = fakeSchool({
    "OrderRoom1.aspx": (form) => (form ? "<script>alert('預約成功');</script>" : DISCUSSION_FORM),
  });
  for (const wrong of [
    { people: booking.people.slice(1) },
    { contact: { ...booking.contact, id: "S000" } },
    { end: "09:00" },
    { end: "14:10" },
    { start: "07:00" },
    { start: "10:05" },
    { purpose: "" },
  ]) {
    await assert.rejects(async () => site.book({ ...booking, ...wrong }), (error) => error.code === "LIBRARY_BOOKING_INVALID");
  }
  assert.equal(sent.length, 0);
  assert.equal((await site.book(booking)).ok, true);
  assert.equal(sent.length, 1);
  const { form } = sent[0];
  assert.deepEqual(
    [form.tbNOP, form.txbSID6, form.txbSName6, form.txbSID7, form.ddlHour2, form.ddlMinute2],
    ["6", "s105", "組員5", "", "12", "30"],
  );
  await assert.rejects(async () => site.book({ kind: "screening" }), (error) => error.code === "LIBRARY_BOOKING_INVALID");
});

const DOWNLOADS = `
  <a class="service-link" href="EndNoteDownload.ashx?id=11"><strong>EndNote_X9 (WIN版)</strong><span>下載</span></a>
  <a class="service-link" href="EndNoteDownload.ashx?id=12"><strong>EndNote_X9 (MAC版)</strong></a>`;

function call(site, method, target, { headers = {}, body = {} } = {}) {
  const res = new PassThrough();
  const out = { chunks: [] };
  res.on("data", (chunk) => out.chunks.push(chunk));
  res.writeHead = (status, sent) => {
    res.headersSent = true;
    Object.assign(out, { status, headers: sent });
  };
  const tools = {
    sendJson: (_res, status, json) => Object.assign(out, { status, json }),
    sendError: (_res, status, message, code) => Object.assign(out, { status, message, code }),
    readJsonBody: async () => body,
  };
  return handleLibrarySiteRequest({ method, headers }, res, new URL(`http://localhost${target}`), tools, site).then(
    (handled) => Object.assign(out, { handled }),
  );
}

test("downloads are listed, then streamed only for a listed file", async () => {
  assert.deepEqual(parseEndnoteDownloads(DOWNLOADS).map((file) => [file.id, file.platform]), [
    ["11", "Windows"],
    ["12", "macOS"],
  ]);
  const asked = [];
  const { site } = fakeSchool({
    "dslist.aspx": () => DOWNLOADS,
    "EndNoteDownload.ashx": (_form, url) => {
      asked.push(url.search);
      return new Response("ZIP", {
        headers: { "content-disposition": 'attachment; filename="End"Note\r.zip"'.replace("\r", ""), "content-length": "3" },
      });
    },
  });
  const file = await call(site, "GET", "/api/library/downloads/11");
  assert.equal(file.status, 200);
  assert.equal(Buffer.concat(file.chunks).toString(), "ZIP");
  assert.match(file.headers["Content-Disposition"], /^attachment; filename="[\w.() -]+"$/);
  assert.equal(file.headers["Cache-Control"], "no-store, private");
  const missing = await call(site, "GET", "/api/library/downloads/99");
  assert.equal(missing.status, 404);
  assert.deepEqual(asked, ["?id=11"]);
});

test("room routes need JSON for changes, and leave other paths alone", async () => {
  const calls = [];
  const site = {
    book: async (input) => (calls.push(["book", input]), { ok: true }),
    cancelCarrel: async (id) => (calls.push(["cancel", id]), { ok: true }),
    getCalendar: async (input) => (calls.push(["calendar", input]), { days: [] }),
    getBookingForm: async () => {
      throw new Error("secret detail");
    },
  };
  const json = { "content-type": "application/json" };
  for (const path of ["book", "cancel"]) {
    assert.equal((await call(site, "POST", `/api/library/rooms/${path}`)).status, 415);
    assert.equal((await call(site, "GET", `/api/library/rooms/${path}`)).handled, false);
  }
  assert.deepEqual(calls, []);
  await call(site, "POST", "/api/library/rooms/book", { headers: json, body: CARREL });
  await call(site, "POST", "/api/library/rooms/cancel", { headers: json, body: { id: 5 } });
  await call(site, "GET", "/api/library/rooms/calendar?kind=screening&room=2&month=2026-12&refresh=1");
  assert.deepEqual(calls, [
    ["book", CARREL],
    ["cancel", "5"],
    ["calendar", { kind: "screening", room: "2", month: "2026-12", refresh: true }],
  ]);
  const failed = await call(site, "GET", "/api/library/rooms/form?kind=carrel");
  assert.equal(failed.status, 500);
  assert.doesNotMatch(failed.message, /secret/);
  for (const path of ["/api/library/downloads/../x", "/api/library/roomsx", "/api/other/rooms/form", "/api/library/constructor"]) {
    assert.equal((await call(site, "GET", path)).handled, false, path);
  }
});
