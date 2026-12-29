// The school's room-booking and EndNote pages (`libap.nutc.edu.tw/OrderRoom2026`).
//
// They are ASP.NET WebForms pages behind the same Microsoft 365 login as the library
// account, so `library-account.js` opens them and this module reads and submits the forms.
//
// The room calendars put other students' names in tooltips. Those are dropped while
// parsing: only the room, the time and whether it is taken ever leave this module.
//
// Bookings and cancellations are sent once and never repeated.

import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  LIBRARY_SITE_BASE,
  LIBRARY_SITE_ORIGIN,
  answerJson,
  libraryAccount,
} from "./library-account.js";
import { decodeHtmlEntities, stripHtml } from "./library-parsers.js";

const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const REQUEST_TIMEOUT_MS = 20_000;
const CALENDAR_TTL_MS = 2 * 60_000;
// The list rarely changes, and reading it means opening Chromium.
const DOWNLOADS_TTL_MS = 24 * 60 * 60_000;
const MAX_MONTHS_AHEAD = 3;
const SIGNED_OUT = "LIBRARY_SITE_SIGNED_OUT";

const CALENDARS = {
  carrel: { page: "RoomCAL2.aspx", rooms: [] },
  discussion: { page: "RoomCAL1.aspx", rooms: [] },
  screening: { page: "RoomCAL.aspx", rooms: ["1", "2", "3"] },
};
const CARREL_PAGE = "OrderRoom2.aspx";
const CARREL_RECORDS_PAGE = "CancelRoom2.aspx";
const DISCUSSION_PAGE = "OrderRoom1.aspx";
const DOWNLOADS_PAGE = "dslist.aspx";
const DISCUSSION_PEOPLE = { min: 6, max: 20 };

function siteError(message, code, statusCode) {
  return Object.assign(new Error(message), { code, statusCode });
}
const invalid = (message) => siteError(message, "LIBRARY_BOOKING_INVALID", 400);
const refused = (message) => siteError(message, "LIBRARY_BOOKING_REFUSED", 409);
const unknown = (where) =>
  siteError(
    `學校沒有明確回覆，無法確定是否已完成。請先到${where}確認，不要重複送出。`,
    "LIBRARY_BOOKING_UNKNOWN",
    504,
  );

// ---------------------------------------------------------------------------
// WebForms pages

function attributes(tag) {
  const out = {};
  for (const [, name, , double, single, bare] of tag.matchAll(
    /([\w:-]+)(\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
  )) {
    out[name.toLowerCase()] ??= decodeHtmlEntities(double ?? single ?? bare ?? "");
  }
  return out;
}

/** The fields a browser would send for a page's form, leaving out its buttons and files. */
export function readForm(html = "") {
  const fields = new Map();
  const options = {};
  const pattern =
    /<input\b([^>]*)>|<select\b([^>]*)>([\s\S]*?)<\/select>|<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/gi;
  for (const [, input, select, choices, area, text] of String(html).matchAll(pattern)) {
    const field = attributes(input ?? select ?? area);
    const type = input === undefined ? "" : (field.type || "text").toLowerCase();
    if (!field.name || ["submit", "button", "image", "file", "reset"].includes(type)) continue;
    let value = field.value || "";
    if (select !== undefined) {
      const list = [...choices.matchAll(/<option\b([^>]*)>([^<]*)/gi)].map(([, tag, label]) => {
        const option = attributes(tag);
        const name = decodeHtmlEntities(label).trim();
        return { value: option.value ?? name, label: name, selected: "selected" in option };
      });
      options[field.name] = list.map(({ value: key, label }) => ({ value: key, label }));
      value = (list.find((option) => option.selected) || list[0])?.value ?? "";
    } else if (area !== undefined) {
      value = decodeHtmlEntities(text).replace(/^\r?\n/, "");
    } else if (type === "radio" || type === "checkbox") {
      if (!("checked" in field)) continue;
      value ||= "on";
      // The browser leaves a disabled choice out, but it still says who the school thinks this is.
      if ("disabled" in field) {
        options[`${field.name}:fixed`] = value;
        continue;
      }
    }
    if (!("disabled" in field)) fields.set(field.name, value);
  }
  return { fields, options };
}

/** What the page says back: a startup `alert(...)` or its message label. */
export function readFeedback(html = "") {
  // Scripts that define functions hold the form's own checks, not a reply.
  for (const [, script] of String(html).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (/\bfunction\b/.test(script)) continue;
    const quoted = script.match(/\balert\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/);
    if (quoted) {
      const text = quoted[2].replace(/\\[nrt]/g, " ").replace(/\\(.)/g, "$1");
      return stripHtml(text).slice(0, 300);
    }
  }
  const label = String(html).match(/<span\b[^>]*\bid=["']lbMsg["'][^>]*>([\s\S]*?)<\/span>/i);
  return label ? stripHtml(label[1]).slice(0, 300) : "";
}

/** "done", "refused", or "unknown" when the wording settles nothing. */
export function judgeFeedback(text = "") {
  if (/失敗|未成功|不成功/.test(text)) return "refused";
  if (/成功|已送出|已完成|完成預約|受理|已取消/.test(text)) return "done";
  if (/已被|已有|額滿|不可|不得|不能|不符|超過|錯誤|請|無法|只能|僅|重複|衝突|尚未|未開放/.test(text)) {
    return "refused";
  }
  return "unknown";
}

// ---------------------------------------------------------------------------
// Calendars

const CARREL_STATES = { 1: "pending", 2: "approved" };
const TIME_COLOURS = { FF0000: "pending", "37D529": "approved" };
const CARREL_SLOT = /整天|9-13時|13-17時|17-21時/;
const TIME_RANGE = /^(?:\d{1,2}:\d{2}~\d{1,2}:\d{2}|第\d+節~第\d+節)$/;

/** Bookings per day, without names. Refused and cancelled bookings leave the room free. */
export function parseRoomCalendar(html = "") {
  const text = String(html);
  const heading = text.match(/>(\d{4})年(\d{1,2})月</);
  if (!heading) return null;
  const [, year, month] = heading;
  const target = (title) =>
    text.match(new RegExp(`__doPostBack\\('Calendar1','(V\\d+)'\\)"[^>]*title="${title}"`))?.[1] || "";

  const days = [];
  const dayLink = /title="(\d{1,2})月(\d{1,2})日">\d{1,2}<\/a>/g;
  const links = [...text.matchAll(dayLink)];
  links.forEach((link, index) => {
    // The grid also shows the ends of the neighbouring months.
    if (Number(link[1]) !== Number(month)) return;
    const rest = text.slice(link.index + link[0].length, links[index + 1]?.index);
    const cell = rest.split(/<\/table>/i)[0];
    const bookings = [];
    for (const [tag, room] of cell.matchAll(/<div\b[^>]*class=['"]status\d['"][^>]*>([^<]*)<\/div>/gi)) {
      const state = CARREL_STATES[tag.match(/status(\d)/)[1]];
      const slot = attributes(tag.slice(4, tag.indexOf(">"))).title?.match(CARREL_SLOT)?.[0];
      if (state) bookings.push({ room: room.replace(/\D/g, ""), time: slot || "時段不明", state });
    }
    for (const [, tag, inner] of cell.matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi)) {
      const state = TIME_COLOURS[tag.match(/color:#([0-9A-F]{6})/i)?.[1].toUpperCase()];
      const time = stripHtml(inner);
      if (state) bookings.push({ time: TIME_RANGE.test(time) ? time : "時段不明", state });
    }
    days.push({
      date: `${year}-${month.padStart(2, "0")}-${link[2].padStart(2, "0")}`,
      closed: cell.includes("暫不開放"),
      bookings,
    });
  });
  return {
    month: `${year}-${month.padStart(2, "0")}`,
    previous: target("移至上個月"),
    next: target("移至下個月"),
    days,
  };
}

// ---------------------------------------------------------------------------
// The owner's own carrel bookings

/**
 * Rows of the records table. The page's columns are passed through by name, because the
 * only thing this site needs to understand is which button cancels which booking.
 */
export function parseCarrelBookings(html = "") {
  const text = String(html).replace(/<script\b[\s\S]*?<\/script>/gi, "");
  const bookings = [];
  let headings = [];
  for (const [, row] of text.matchAll(/<tr\b[^>]*>((?:(?!<tr\b)[\s\S])*?)<\/tr>/gi)) {
    const heads = [...row.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(([, cell]) => stripHtml(cell));
    if (heads.length) {
      headings = heads;
      continue;
    }
    if (!headings.length) continue;
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(([, cell]) => stripHtml(cell));
    const details = cells
      .map((value, index) => ({ label: headings[index] || "", value: value.slice(0, 200) }))
      .filter((cell) => cell.label && cell.value && !/取消/.test(cell.label));
    if (details.length < 2) continue;

    let button = null;
    for (const [tag] of row.matchAll(/<(?:input|button|a)\b[^>]*>/gi)) {
      const control = attributes(tag);
      const id = control.onclick?.match(/CancelRoom\(\s*['"]?(\d+)/)?.[1];
      if (!id || "disabled" in control) continue;
      const postback = `${control.onclick} ${control.href || ""}`.match(/__doPostBack\('([^']*)','([^']*)'\)/);
      const submits = /^<button/i.test(tag)
        ? (control.type || "submit") === "submit"
        : ["submit", "image"].includes(control.type);
      if (!postback && !submits) continue;
      button = { id, name: control.name || "", value: control.value || "", type: control.type, postback };
    }
    bookings.push({ id: button?.id || "", details, button });
  }
  return bookings;
}

const publicBookings = (bookings) => bookings.map(({ id, details }) => ({ id, details }));

export function parseEndnoteDownloads(html = "") {
  const files = new Map();
  for (const [, id, inner] of String(html).matchAll(
    /<a\b[^>]*href=["']EndNoteDownload\.ashx\?id=(\d{1,20})["'][^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const title = stripHtml(inner.match(/<strong>([\s\S]*?)<\/strong>/i)?.[1] || inner);
    if (!title || files.has(id)) continue;
    const platform = /\bWIN/i.test(title) ? "Windows" : /\bMAC/i.test(title) ? "macOS" : "其他";
    files.set(id, { id, title, platform });
  }
  return [...files.values()];
}

// ---------------------------------------------------------------------------
// Checking what the owner typed

function text(value, label, max = 100) {
  const clean = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!clean) throw invalid(`請填寫${label}。`);
  return clean.slice(0, max);
}

function email(value, label) {
  const clean = text(value, label);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw invalid(`${label}格式不正確。`);
  return clean;
}

function day(value, label, now) {
  const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const at = match ? Date.parse(`${match[0]}T00:00:00Z`) : NaN;
  if (!match || Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== match[0]) {
    throw invalid(`請選擇${label}。`);
  }
  const today = new Date(now + 8 * 3_600_000).toISOString().slice(0, 10);
  if (match[0] < today) throw invalid(`${label}不能早於今天。`);
  return { at, iso: match[0], us: `${match[2]}/${match[3]}/${match[1]}` };
}

function choice(value, options, label) {
  const found = (options || []).find((option) => option.value === String(value ?? ""));
  if (!found) throw invalid(`請選擇${label}。`);
  return found.value;
}

function clock(value, label, fields, [hourField, minuteField]) {
  const match = String(value ?? "").match(/^(\d{1,2}):(\d{2})$/);
  if (!match) throw invalid(`請選擇${label}。`);
  const hour = choice(String(Number(match[1])), fields[hourField], label);
  const minute = choice(String(Number(match[2])), fields[minuteField], label);
  return { hour, minute, total: Number(hour) * 60 + Number(minute) };
}

// ---------------------------------------------------------------------------
// Service

export function createLibrarySite({
  account = libraryAccount,
  fetchFn = (...args) => fetch(...args),
  now = () => Date.now(),
} = {}) {
  const calendars = new Map();
  let downloads = null;
  let bookingInFlight = false;

  async function send(service, page, { form, multipart = false, signal } = {}) {
    const cookies = await account.openSite(service);
    const address = `${LIBRARY_SITE_ORIGIN}${LIBRARY_SITE_BASE}${page}`;
    let body;
    if (form) {
      body = multipart ? new FormData() : new URLSearchParams();
      for (const [name, value] of form) body.append(name, value);
      if (multipart) body.append("File1", new Blob([]), "");
    }
    const response = await fetchFn(address, {
      method: form ? "POST" : "GET",
      headers: {
        "User-Agent": USER_AGENT,
        Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
        ...(form ? { Referer: address, Origin: LIBRARY_SITE_ORIGIN } : {}),
      },
      body,
      redirect: "manual",
      signal: signal || AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    for (const line of response.headers.getSetCookie?.() || []) {
      const [, name, value] = line.match(/^([^=;]+)=([^;]*)/) || [];
      if (name) cookies.set(name.trim(), value);
    }
    return response;
  }

  /** One read. The site sends anyone without a session to another page. */
  async function load(service, page, options) {
    let response;
    try {
      response = await send(service, page, options);
      if (response.ok) return await response.text();
    } catch (error) {
      if (Number.isInteger(error?.statusCode)) throw error;
      throw siteError("學校的系統沒有回應，請稍後再試。", "LIBRARY_SITE_UNAVAILABLE", 502);
    }
    void response.body?.cancel().catch(() => {});
    if (response.status >= 300 && response.status < 400) {
      throw siteError("學校的系統暫時無法使用，請稍後再試。", SIGNED_OUT, 502);
    }
    throw siteError("學校的系統暫時無法使用，請稍後再試。", "LIBRARY_SITE_UNAVAILABLE", 502);
  }

  /** Run a task made only of reads; if the session has ended, sign in and start it over. */
  async function reading(service, task) {
    try {
      return await task();
    } catch (error) {
      if (error?.code !== SIGNED_OUT) throw error;
      await account.openSite(service, { force: true });
      return task();
    }
  }

  // ----- Calendars

  async function getCalendar({ kind, room = "", month = "", refresh = false } = {}) {
    const calendar = Object.hasOwn(CALENDARS, kind) ? CALENDARS[kind] : null;
    if (!calendar) throw invalid("未知的空間類型。");
    const wantedRoom = calendar.rooms.length ? choice(room || "1", calendar.rooms.map((value) => ({ value })), "放映室") : "";
    const thisMonth = new Date(now() + 8 * 3_600_000).toISOString().slice(0, 7);
    const wanted = month || thisMonth;
    if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(wanted)) throw invalid("月份格式不正確。");
    const serial = (value) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5));
    const ahead = serial(wanted) - serial(thisMonth);
    if (ahead < 0 || ahead > MAX_MONTHS_AHEAD) throw invalid("只能查看這個月到三個月後的預約。");

    const key = `${kind}|${wantedRoom}|${wanted}`;
    const cached = calendars.get(key);
    if (!refresh && cached && now() - cached.at < CALENDAR_TTL_MS) return cached.value;

    const value = await reading("space", async () => {
      let html = await load("space", calendar.page);
      const press = async (target, argument = "", changes = {}) => {
        const { fields } = readForm(html);
        for (const [name, entry] of Object.entries(changes)) fields.set(name, entry);
        fields.set("__EVENTTARGET", target);
        fields.set("__EVENTARGUMENT", argument);
        html = await load("space", calendar.page, { form: fields });
      };
      if (wantedRoom && readForm(html).fields.get("RBLRoom") !== wantedRoom) {
        await press(`RBLRoom$${Number(wantedRoom) - 1}`, "", { RBLRoom: wantedRoom });
      }
      let shown = parseRoomCalendar(html);
      for (let i = 0; shown && shown.month !== wanted && i <= MAX_MONTHS_AHEAD; i += 1) {
        const target = shown.month < wanted ? shown.next : shown.previous;
        if (!target) break;
        await press("Calendar1", target);
        shown = parseRoomCalendar(html);
      }
      if (shown?.month !== wanted) {
        throw siteError("無法讀取學校的預約月曆。", "LIBRARY_SITE_CHANGED", 502);
      }
      return { kind, room: wantedRoom, month: wanted, days: shown.days };
    });
    calendars.set(key, { at: now(), value });
    if (calendars.size > 24) calendars.delete(calendars.keys().next().value);
    return value;
  }

  // ----- Bookings

  /** One change at a time, so a double click cannot book twice. */
  async function change(task) {
    if (bookingInFlight) {
      throw siteError("上一個動作還在處理中，請稍候。", "LIBRARY_BOOKING_BUSY", 409);
    }
    bookingInFlight = true;
    try {
      return await task();
    } finally {
      bookingInFlight = false;
    }
  }

  async function loadForm(page, required) {
    return reading("space", async () => {
      const html = await load("space", page);
      const form = readForm(html);
      if (required.some((name) => !form.fields.has(name))) {
        const said = readFeedback(html);
        throw said
          ? refused(`學校的回覆：${said}`)
          : siteError("學校的預約表單已變更，請改到學校的系統預約。", "LIBRARY_SITE_CHANGED", 502);
      }
      return { ...form, before: readFeedback(html) };
    });
  }

  /** Submit once. Any answer that settles nothing comes back as `outcome: "unknown"`. */
  async function submit(page, fields, { before, multipart = false }) {
    calendars.clear();
    let html = "";
    try {
      const response = await send("space", page, { form: fields, multipart });
      if (response.ok) html = await response.text();
      else void response.body?.cancel().catch(() => {});
    } catch {
      return { outcome: "unknown", message: "" };
    }
    const message = readFeedback(html);
    return message && message !== before
      ? { outcome: judgeFeedback(message), message }
      : { outcome: "unknown", message: "" };
  }

  const loadCarrelBookings = async () => parseCarrelBookings(await load("space", CARREL_RECORDS_PAGE));

  async function getCarrelBookings() {
    return { bookings: publicBookings(await reading("space", loadCarrelBookings)) };
  }

  async function getBookingForm(kind) {
    if (kind === "carrel") {
      const { fields, options } = await loadForm(CARREL_PAGE, ["tbDate1", "ddlRoom", "ddlTimePeriod"]);
      const role = options["RBLType:fixed"] || fields.get("RBLType") || "";
      return {
        kind,
        role,
        name: fields.get("tbName") || "",
        email: fields.get("tbEMail") || "",
        rooms: carrelRooms(options.ddlRoom, role),
        slots: options.ddlTimePeriod,
        maxDays: role === "學生" ? 1 : 7,
      };
    }
    if (kind === "discussion") {
      const { fields, options } = await loadForm(DISCUSSION_PAGE, ["tbDate", "tbNOP", "tbName1"]);
      return {
        kind,
        name: fields.get("tbName") || "",
        email: fields.get("tbEMail") || "",
        rooms: options.ddlRoom,
        people: DISCUSSION_PEOPLE,
        hours: options.ddlHour1.map((option) => Number(option.value)),
        minutes: options.ddlMinute1.map((option) => Number(option.value)),
      };
    }
    throw invalid("這種空間請到學校的系統預約。");
  }

  /** The school keeps rooms 1–3 for students; teachers and graduates get the rest. */
  function carrelRooms(rooms = [], role = "") {
    return role === "學生" ? rooms : rooms.slice(3);
  }

  async function bookCarrel(input) {
    const start = day(input.date, "使用日期", now());
    const end = input.endDate ? day(input.endDate, "結束日期", now()) : start;
    const mine = {
      tbClassName: text(input.department, "所屬單位（系與班級）"),
      tbTEL: text(input.phone, "聯絡電話", 30),
      tbEMail1: email(input.altEmail, "備用電子郵件"),
    };
    const { fields, options, before } = await loadForm(CARREL_PAGE, [
      "tbDate1", "tbDate2", "tbDays", "tbName", "tbSID", "tbEMail", "tbEMail1", "tbTEL",
      "tbClassName", "ddlRoom", "ddlTimePeriod",
    ]);
    const role = options["RBLType:fixed"] || fields.get("RBLType") || "";
    const days = (end.at - start.at) / 86_400_000 + 1;
    const longest = role === "學生" ? 1 : 7;
    if (days < 1 || days > longest) {
      throw invalid(longest === 1 ? "學生一次只能預約一天。" : `一次最多預約 ${longest} 天。`);
    }
    const slot = choice(input.slot, options.ddlTimePeriod, "使用時段");
    const wholeDay = options.ddlTimePeriod[0]?.value;
    if (days > 1 && slot !== wholeDay) throw invalid("預約多天時只能選整天。");
    if (role === "學生" && slot === wholeDay) throw invalid("學生不能預約整天，請選擇一個時段。");
    const room = choice(input.room, carrelRooms(options.ddlRoom, role), "研究小間");

    for (const [name, value] of Object.entries({
      ...mine,
      tbDate1: start.us,
      tbDate2: end.us,
      tbDays: String(days),
      ddlTimePeriod: slot,
      ddlRoom: room,
      btnOrder: "確定預約",
    })) fields.set(name, value);

    const known = new Set((await reading("space", loadCarrelBookings)).map(bookingKey));
    const { outcome, message } = await submit(CARREL_PAGE, fields, { before, multipart: true });
    if (outcome === "refused") throw refused(`學校沒有接受：${message}`);
    const bookings = await reading("space", loadCarrelBookings).catch(() => null);
    const added = bookings?.some((booking) => !known.has(bookingKey(booking)));
    if (outcome !== "done" && !added) throw unknown("「我的研究小間預約」");
    return { ok: true, message, bookings: bookings ? publicBookings(bookings) : null };
  }

  async function cancelCarrel(id) {
    const find = (bookings) => bookings.find((booking) => booking.id && booking.id === id);
    const { fields, booking, before } = await reading("space", async () => {
      const html = await load("space", CARREL_RECORDS_PAGE);
      return {
        fields: readForm(html).fields,
        before: readFeedback(html),
        booking: find(parseCarrelBookings(html)),
      };
    });
    if (!booking) {
      throw siteError("找不到可以取消的預約，學校只開放取消明天以後的預約。", "LIBRARY_BOOKING_INVALID", 404);
    }
    const { name, value, type, postback } = booking.button;
    fields.set("CancelID", id);
    if (postback) {
      fields.set("__EVENTTARGET", postback[1]);
      fields.set("__EVENTARGUMENT", postback[2]);
    } else if (name && type === "image") {
      fields.set(`${name}.x`, "1");
      fields.set(`${name}.y`, "1");
    } else if (name) {
      fields.set(name, value);
    }
    const { outcome, message } = await submit(CARREL_RECORDS_PAGE, fields, { before });
    if (outcome === "refused") throw refused(`學校沒有接受：${message}`);
    const bookings = await reading("space", loadCarrelBookings).catch(() => null);
    // The list is the proof: a booking that can still be cancelled was not cancelled.
    if (bookings ? find(bookings) : outcome !== "done") throw unknown("學校的空間預約系統");
    return { ok: true, message, bookings: bookings ? publicBookings(bookings) : null };
  }

  async function bookDiscussion(input) {
    const date = day(input.date, "使用日期", now());
    const contact = input.contact || {};
    const people = (Array.isArray(input.people) ? input.people : [])
      .map((person) => ({ id: String(person?.id ?? "").trim(), name: String(person?.name ?? "").trim() }))
      .filter((person) => person.id || person.name);
    if (people.length < DISCUSSION_PEOPLE.min || people.length > DISCUSSION_PEOPLE.max) {
      throw invalid(`使用人數需為 ${DISCUSSION_PEOPLE.min} 到 ${DISCUSSION_PEOPLE.max} 人。`);
    }
    const mine = {
      tbClassName: text(input.department, "單位或系所"),
      tbNOP: String(people.length),
      tbTEL: text(input.phone, "聯絡電話", 30),
      tbName1: text(contact.name, "聯絡人姓名", 50),
      tbSID1: text(contact.id, "聯絡人學號", 20),
      tbTEL1: text(contact.phone, "聯絡人電話", 30),
      tbEMail1: email(contact.email, "聯絡人電子郵件"),
      tbMemo: text(input.purpose, "事由", 300),
      tbDate: date.us,
    };
    people.forEach((person, index) => {
      mine[`txbSID${index + 1}`] = text(person.id, `第 ${index + 1} 位使用人的學號`, 20);
      mine[`txbSName${index + 1}`] = text(person.name, `第 ${index + 1} 位使用人的姓名`, 50);
    });
    const { fields, options, before } = await loadForm(DISCUSSION_PAGE, [
      ...Object.keys(mine), "tbName", "tbSID", "tbEMail", "ddlRoom",
      "ddlHour1", "ddlMinute1", "ddlHour2", "ddlMinute2",
    ]);
    if (mine.tbSID1.toLowerCase() === fields.get("tbSID").trim().toLowerCase()) {
      throw invalid("聯絡人不能是申請人自己。");
    }
    const start = clock(input.start, "開始時間", options, ["ddlHour1", "ddlMinute1"]);
    const end = clock(input.end, "結束時間", options, ["ddlHour2", "ddlMinute2"]);
    if (end.total <= start.total) throw invalid("結束時間必須晚於開始時間。");
    if (end.total - start.total > 240) throw invalid("一次最多預約 4 小時。");

    for (const [name, value] of Object.entries({
      ...mine,
      ddlHour1: start.hour,
      ddlMinute1: start.minute,
      ddlHour2: end.hour,
      ddlMinute2: end.minute,
      btnOrder: "確定預約",
    })) fields.set(name, value);
    const { outcome, message } = await submit(DISCUSSION_PAGE, fields, { before });
    if (outcome === "refused") throw refused(`學校沒有接受：${message}`);
    if (outcome !== "done") throw unknown("討論室月曆或學校寄出的確認信");
    return { ok: true, message };
  }

  function book({ kind, ...input } = {}) {
    if (kind === "carrel") return change(() => bookCarrel(input));
    if (kind === "discussion") return change(() => bookDiscussion(input));
    throw invalid("這種空間請到學校的系統預約。");
  }

  // ----- EndNote

  async function getDownloads() {
    await account.requireConnected();
    if (!downloads || now() - downloads.at > DOWNLOADS_TTL_MS) {
      const files = await reading("endnote", async () =>
        parseEndnoteDownloads(await load("endnote", DOWNLOADS_PAGE)),
      );
      downloads = files.length ? { at: now(), files } : null;
      return { files };
    }
    return { files: downloads.files };
  }

  /** The school's own response for one file, still unread: installers are hundreds of MB. */
  async function openDownload(id, signal) {
    const { files } = await getDownloads();
    if (!files.some((file) => file.id === id)) {
      throw siteError("找不到指定的下載項目。", "LIBRARY_DOWNLOAD_INVALID", 404);
    }
    return reading("endnote", async () => {
      const slow = new AbortController();
      const timer = setTimeout(() => slow.abort(), REQUEST_TIMEOUT_MS);
      signal?.addEventListener("abort", () => slow.abort(), { once: true });
      let response;
      try {
        response = await send("endnote", `EndNoteDownload.ashx?id=${id}`, { signal: slow.signal });
      } catch (error) {
        if (Number.isInteger(error?.statusCode)) throw error;
        throw siteError("學校的下載系統沒有回應，請稍後再試。", "LIBRARY_DOWNLOAD_FAILED", 502);
      } finally {
        clearTimeout(timer);
      }
      const file = /^attachment/i.test(response.headers.get("content-disposition") || "");
      if (response.ok && file && response.body) return response;
      void response.body?.cancel().catch(() => {});
      throw siteError(
        "學校的下載系統暫時無法提供檔案，請稍後再試。",
        response.status >= 300 && response.status < 400 ? SIGNED_OUT : "LIBRARY_DOWNLOAD_FAILED",
        502,
      );
    });
  }

  return {
    getCalendar,
    getBookingForm,
    getCarrelBookings,
    book,
    cancelCarrel: (id) => change(() => cancelCarrel(id)),
    getDownloads,
    openDownload,
  };
}

function bookingKey(booking) {
  return booking.id || JSON.stringify(booking.details);
}

const librarySite = createLibrarySite();

// ---------------------------------------------------------------------------
// Routes

async function sendDownload(req, res, id, site) {
  const gone = new AbortController();
  res.on("close", () => gone.abort());
  const response = await site.openDownload(id, gone.signal);
  const given = response.headers.get("content-disposition").match(/filename="?([^";]+)/i)?.[1] || "";
  const filename = given.replace(/[^\w.() -]/g, "_") || `endnote-${id}.zip`;
  const length = response.headers.get("content-length");
  res.writeHead(200, {
    "Content-Type": "application/octet-stream",
    ...(length ? { "Content-Length": length } : {}),
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "no-store, private",
    "X-Content-Type-Options": "nosniff",
  });
  // A dropped connection ends the download on both sides; there is nobody left to tell.
  await pipeline(Readable.fromWeb(response.body), res).catch(() => {});
}

/** Dispatch `/api/library/rooms*` and `/api/library/downloads*`. Returns true if handled. */
export async function handleLibrarySiteRequest(
  req,
  res,
  url,
  { sendJson, sendError, readJsonBody },
  site = librarySite,
) {
  const query = (name) => url.searchParams.get(name) || "";
  const routes = {
    "GET /rooms/calendar": () =>
      site.getCalendar({
        kind: query("kind"),
        room: query("room"),
        month: query("month"),
        refresh: query("refresh") === "1",
      }),
    "GET /rooms/form": () => site.getBookingForm(query("kind")),
    "GET /rooms/bookings": () => site.getCarrelBookings(),
    "POST /rooms/book": async () => site.book(await readJsonBody(req, 16 * 1024)),
    "POST /rooms/cancel": async () =>
      site.cancelCarrel(String((await readJsonBody(req, 8 * 1024)).id || "")),
    "GET /downloads": () => site.getDownloads(),
  };
  const path = url.pathname.replace(/^\/api\/library(?=\/)/, "");
  if (path === url.pathname) return false;
  const file = req.method === "GET" && path.match(/^\/downloads\/(\d{1,20})$/);
  if (file) {
    try {
      await sendDownload(req, res, file[1], site);
    } catch (error) {
      if (!res.headersSent) {
        sendError(
          res,
          error?.statusCode || 500,
          error?.statusCode ? error.message : "下載失敗，請稍後再試。",
          error?.code || "LIBRARY_DOWNLOAD_FAILED",
        );
      }
    }
    return true;
  }
  const route = `${req.method} ${path}`;
  if (!Object.hasOwn(routes, route)) return false;
  await answerJson(req, res, { sendJson, sendError, run: routes[route] });
  return true;
}
