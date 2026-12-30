import { createDashboardModuleCard } from "../public/dashboard-cards.js";
(() => {
  "use strict";

  // Public demo: no API calls, university cookies, credentials or real student
  // information. Only local browser settings/links can be persisted.
  const STORAGE = "nutc-portal-demo-v1";
  const DEFAULT_SHORTCUTS = [{ name: "示範捷徑", url: "https://example.com", pinned: true }];
  const DEMO_SERVICE_LIST = Object.freeze([
    { id: "student", name: "學生管理", subtitle: "課表、學籍與學生資訊", icon: "graduation-cap", accent: "218 184 125", defaultPinned: true, demoHref: "./ais.html", description: "互動展示學生管理中心（/ais）：課表、缺曠、成績、修課進度、個人資料與校務公告。" },
    { id: "mail", name: "WebMail", subtitle: "校務信箱與通知", icon: "mail", accent: "108 196 199", defaultPinned: true, description: "校務信箱通知入口的示範。公開 Demo 不會開啟或讀取真實信件。" },
    { id: "events", name: "活動報名", subtitle: "活動、報名與投票", icon: "clipboard-check", accent: "114 173 111", defaultPinned: true, description: "校園活動與投票入口的示範。此處不會送出任何實際報名。" },
    { id: "learning", name: "學習歷程", subtitle: "EP 學習歷程與成果", icon: "route", accent: "242 112 132", defaultPinned: true, description: "展示 EP 學習歷程與成果查詢的入口樣式。所有內容均為樣本。" },
    { id: "tron", name: "TronClass", subtitle: "課程、教材、作業與測驗", icon: "book-open-check", accent: "117 189 178", defaultPinned: true, demoHref: "./tronclass.html", description: "互動展示 TronClass 學習中心：待辦、課程章節、練習測驗作答與問 AI 解析。" },
    { id: "library", name: "圖書館系統", subtitle: "館藏查詢與電子資源", icon: "library", accent: "218 184 125", defaultPinned: true, demoHref: "./library.html", description: "互動展示圖書館中心：全館館藏、標籤篩選、書目詳情、個人清單與電子資料庫。" },
    { id: "code-judger", name: "Code Judger", subtitle: "程式解題與線上評測", icon: "code-2", accent: "224 185 128", defaultPinned: false, description: "程式解題與作業評測平台入口的示範預覽。" },
    { id: "learning-outcomes", name: "教學品保", subtitle: "教學評量與學習成效", icon: "bar-chart-3", accent: "114 173 111", defaultPinned: false, description: "教學評量與學習成效入口的示範預覽。" },
    { id: "ucan", name: "UCAN 職能", subtitle: "職能診斷與職涯探索", icon: "compass", accent: "108 196 199", defaultPinned: false, description: "職能診斷與職涯探索平台入口的示範預覽。" },
    { id: "language-center", name: "外語自學", subtitle: "外語學習資源與軟體", icon: "languages", accent: "160 191 120", defaultPinned: false, description: "語言中心外語自學軟體入口的示範預覽。" },
    { id: "campus-card", name: "IC 卡掛失", subtitle: "學生證與 IC 卡掛失", icon: "credit-card", accent: "199 154 244", defaultPinned: false, description: "校園 IC 卡線上掛失服務入口的示範預覽。" },
    { id: "general-affairs", name: "總務報修", subtitle: "校園設備與場地報修", icon: "wrench", accent: "108 196 199", defaultPinned: false, description: "校園設備與場地報修系統入口的示範預覽。" },
    { id: "counseling", name: "諮商系統", subtitle: "心理諮商預約與服務", icon: "message-circle-heart", accent: "242 146 120", defaultPinned: false, description: "諮商預約服務入口的示範預覽。" },
    { id: "epidemic-report", name: "自主回報", subtitle: "健康與自主回報登記", icon: "heart-pulse", accent: "117 189 178", defaultPinned: false, description: "健康與自主回報系統入口的示範預覽。" },
    { id: "rd-service", name: "研發整合", subtitle: "研發計畫與相關服務", icon: "flask-conical", accent: "199 154 244", defaultPinned: false, description: "研發整合服務系統入口的示範預覽。" },
    { id: "tronclass-app", name: "TronClass APP", subtitle: "行動版教學平台應用", icon: "smartphone", accent: "114 173 111", defaultPinned: false, description: "行動版教學平台應用入口的示範預覽。" },
  ]);
  const SERVICES = Object.freeze(
    Object.fromEntries(DEMO_SERVICE_LIST.map((item) => [item.id, item])),
  );
  const DEFAULT_PINNED_SERVICES = DEMO_SERVICE_LIST
    .filter((item) => item.defaultPinned)
    .map((item) => item.id);
  let COURSES = Object.freeze({
    "0-3": ["學涯規劃", "7605 · 範例課程"],
    "0-5": ["民法", "3701 · 示範教師"],
    "1-0": ["體育", "0000 · 示範教師"],
    "1-5": ["程式設計與應用", "3806 · 範例教室"],
    "2-0": ["大學之道", "3309 · 示範教師"],
    "2-4": ["經濟學", "3701 · 範例教室"],
    "2-7": ["週會 / 班會", "3701 · 示範教室"],
    "3-5": ["會計學", "3702 · 範例教室"],
    "4-2": ["服務與學習", "3701 · 範例課程"],
    "4-5": ["國文", "3802 · 示範教師"],
  });
  const PERIODS = [
    ["08:10", "09:00"], ["09:10", "10:00"], ["10:10", "11:00"],
    ["11:10", "12:00"], ["13:25", "14:15"], ["14:20", "15:10"],
    ["15:20", "16:10"], ["16:15", "17:05"],
  ];
  const EVENING_PERIODS = [
    ["18:25", "19:15"], ["19:20", "20:10"],
    ["20:20", "21:10"], ["21:15", "22:05"],
  ];
  const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];
  const DAY_COURSES = COURSES;
  const EVENING_COURSES = Object.freeze({
    "0-0": ["應用外語", "2101 · 模擬教師"],
    "0-1": ["商業溝通", "2101 · 模擬教師"],
    "1-0": ["資料庫系統", "2303 · 模擬教室"],
    "1-1": ["資料庫實習", "2303 · 模擬教室"],
    "2-1": ["程式設計", "2105 · 模擬課程"],
    "2-2": ["程式設計", "2105 · 模擬課程"],
    "3-1": ["財務管理", "2301 · 模擬課程"],
    "3-2": ["財務管理", "2301 · 模擬課程"],
  });
  const WEEKEND_COURSES = Object.freeze({
    "0-2": ["行銷管理", "2501 · 假日班範例"],
    "0-5": ["職場英語", "2501 · 假日班範例"],
    "1-2": ["資訊應用", "2503 · 假日班範例"],
  });
  let academicProgram = "day";
  const $ = (id) => document.getElementById(id);
  const defaultState = () => ({
    brightness: 100,
    blur: 0,
    motion: true,
    shortcuts: DEFAULT_SHORTCUTS.map(item => ({ ...item })),
    pinnedServices: [...DEFAULT_PINNED_SERVICES],
  });

  function validExternalUrl(value) {
    try {
      const parsed = new URL(String(value).trim());
      if (!["https:", "http:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password || parsed.href.length > 2048) return null;
      return parsed.href;
    } catch { return null; }
  }
  function loadState() {
    const fallback = defaultState();
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE) || "null");
      if (!stored || typeof stored !== "object") return fallback;
      const shortcuts = Array.isArray(stored.shortcuts)
        ? stored.shortcuts.slice(0, 30).flatMap((entry) => {
            const url = validExternalUrl(entry?.url);
            const name = typeof entry?.name === "string" ? entry.name.trim().slice(0, 60) : "";
            return url && name ? [{ name, url, pinned: entry.pinned !== false }] : [];
          })
        : fallback.shortcuts;
      const pinnedServices = Array.isArray(stored.pinnedServices)
        ? [...new Set(stored.pinnedServices.filter((id) => typeof id === "string" && Object.hasOwn(SERVICES,id)))]
        : fallback.pinnedServices;
      return {
        brightness: Number.isFinite(stored.brightness)
          ? Math.min(200, Math.max(0, stored.brightness))
          : fallback.brightness,
        blur: Number.isFinite(stored.blur)
          ? Math.min(100, Math.max(0, stored.blur))
          : fallback.blur,
        motion: typeof stored.motion === "boolean" ? stored.motion : fallback.motion,
        shortcuts,
        pinnedServices: pinnedServices.length ? pinnedServices : fallback.pinnedServices,
      };
    } catch { return fallback; }
  }
  const state = loadState();
  let settingsSnapshot = null;
  function persist() {
    if (settingsSnapshot) return;
    try { localStorage.setItem(STORAGE, JSON.stringify(state)); }
    catch { /* Private browsing may disable storage; session still works. */ }
  }

  const svg = (name) => window.NutcIcons.create(name, "icon");

  let toastTimer;
  function toast(text) {
    const node = $("toast");
    node.textContent = text;
    node.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove("visible"), 2600);
  }
  function openDialog(id) {
    const dialog = $(id);
    if (!dialog.open) dialog.showModal();
  }

  document.addEventListener("click", (event) => {
    const close = event.target.closest("[data-close]");
    if (close) { if(close.dataset.close==="settingsDialog") cancelThemeDraft(); $(close.dataset.close)?.close(); }
    const service = event.target.closest("[data-service]");
    if (service) {
      const item = SERVICES[service.dataset.service];
      if (!item || item.demoHref) return;
      $("serviceDialogTitle").textContent = item.name;
      $("serviceDialogDescription").textContent = item.description;
      openDialog("serviceDialog");
    }
  });

  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const outside = (event, dialog) => {
      const r = dialog.getBoundingClientRect();
      return (
        event.clientX < r.left ||
        event.clientX > r.right ||
        event.clientY < r.top ||
        event.clientY > r.bottom
      );
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener("pointerdown", (event) => {
        pressedOutside = outside(event, dialog);
      });
      dialog.addEventListener("pointerup", (event) => {
        if (pressedOutside && outside(event, dialog)) dialog.close();
      });
    }
  }

  function renderShortcuts() {
    const grid = $("shortcutGrid");
    grid.replaceChildren();
    const pinned = state.shortcuts.filter(entry => entry.pinned !== false);
    if (pinned.length === 0) {
      const empty = document.createElement("p");
      empty.className = "shortcut-empty";
      empty.append(svg("link"), document.createTextNode("尚未釘選捷徑。按「新增 / 管理捷徑」試試看。"));
      grid.append(empty);
      return;
    }
    for (const item of pinned) {
      let descriptionText;
      try { descriptionText = new URL(item.url).hostname; }
      catch { descriptionText = "外部連結"; }
      const card = createDashboardModuleCard({
        tag: "a", accent: "var(--primary)", iconName: "link",
        titleText: item.name, descriptionText, trailingIcon: "external-link",
      });
      card.href = item.url;
      card.target = "_blank";
      card.rel = "noopener noreferrer";
      card.title = "在新分頁開啟：" + item.url;
      grid.append(card);
    }
    window.NutcIcons.render(grid);
  }
  let editingShortcut = -1;
  function resetShortcutEdit() {
    editingShortcut = -1;
    $("shortcutForm").reset();
    $("shortcutPinned").checked = true;
    $("shortcutSubmit").textContent = "新增捷徑";
    $("cancelShortcutEdit").hidden = true;
  }
  $("cancelShortcutEdit").addEventListener("click", resetShortcutEdit);
  function renderShortcutManager() {
    const grid = $("shortcutManagerList");
    grid.replaceChildren();
    if (!state.shortcuts.length) {
      const empty = document.createElement("p");
      empty.className = "section-subtitle";
      empty.textContent = "還沒有捷徑。";
      grid.append(empty);
      return;
    }
    state.shortcuts.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "custom-link-item rounded-[5px] border border-white/[.12] bg-white/[.055] p-3";
      const info = document.createElement("div");
      info.className="custom-link-details";
      const name = document.createElement("strong");
      name.className="block truncate text-sm font-semibold";
      name.textContent = item.name;
      const url = document.createElement("p");
      url.className="mt-1 truncate text-xs text-[var(--muted)]";
      url.title=item.url;
      url.textContent = item.url;
      info.append(name, url);
      const controls = document.createElement("span");
      controls.className = "custom-link-actions";
      const togglePin = document.createElement("button");
      togglePin.type = "button";
      togglePin.textContent = item.pinned !== false ? "取消釘選" : "釘選";
      togglePin.className = "portal-button inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-[5px] px-3 text-xs font-semibold";
      togglePin.prepend(svg(item.pinned===false?"pin":"pin-off"));
      togglePin.setAttribute("aria-label", togglePin.textContent + " " + item.name);
      togglePin.addEventListener("click", () => {
        item.pinned = item.pinned === false;
        persist(); renderShortcuts(); renderShortcutManager();
      });
      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "編輯";
      edit.className = "portal-button inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-[5px] px-3 text-xs font-semibold";
      edit.prepend(svg("pencil"));
      edit.setAttribute("aria-label", "編輯 " + item.name);
      edit.addEventListener("click", () => {
        editingShortcut = index;
        $("shortcutName").value = item.name;
        $("shortcutUrl").value = item.url;
        $("shortcutPinned").checked = item.pinned !== false;
        $("shortcutSubmit").textContent = "儲存修改";
        $("cancelShortcutEdit").hidden = false;
        $("shortcutName").focus();
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.setAttribute("aria-label", "移除 " + item.name);
      remove.title = "移除捷徑";
      remove.className="custom-link-control custom-link-control--danger inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-[5px] px-3 text-xs font-semibold";
      remove.append(svg("trash"),document.createTextNode("刪除"));
      remove.addEventListener("click", () => {
        if (editingShortcut === index) resetShortcutEdit();
        else if (editingShortcut > index) editingShortcut--;
        state.shortcuts.splice(index, 1);
        persist();
        renderShortcuts();
        renderShortcutManager();
        toast("已移除捷徑");
      });
      controls.append(togglePin, edit, remove);
      row.append(info, controls);
      grid.append(row);
    });
  }

  $("manageShortcuts").addEventListener("click", () => {
    renderShortcutManager();
    $("shortcutError").textContent = "";
    resetShortcutEdit();
    openDialog("shortcutDialog");
  });
  $("shortcutForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = $("shortcutName").value.trim();
    const url = validExternalUrl($("shortcutUrl").value);
    if (!name || !url) {
      $("shortcutError").textContent = "請輸入名稱與有效的 http / https 網址。";
      return;
    }
    if (editingShortcut === -1 && state.shortcuts.length >= 30) {
      $("shortcutError").textContent = "最多可以儲存 30 個捷徑。";
      return;
    }
    if (editingShortcut >= 0 && state.shortcuts[editingShortcut]) {
      state.shortcuts[editingShortcut] = {
        ...state.shortcuts[editingShortcut], name: name.slice(0, 60), url, pinned: $("shortcutPinned").checked,
      };
    } else {
      state.shortcuts.push({ name: name.slice(0, 60), url, pinned: $("shortcutPinned").checked });
    }
    persist();
    renderShortcuts();
    renderShortcutManager();
    resetShortcutEdit();
    $("shortcutError").textContent = "";
    toast("捷徑已儲存");
  });

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    hourCycle: "h23",
  });
  function localParts(date = new Date()) {
    const parts = formatter.formatToParts(date);
    return Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, Number(part.value)]));
  }
  function taipeiClock() {
    const now = localParts();
    return String(now.hour).padStart(2, "0") + ":" + String(now.minute).padStart(2, "0");
  }
  function buildSchedule() {
    const parts = localParts();
    const today = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
    const dayIndex = (today.getUTCDay() + 6) % 7;
    const monday = new Date(today.valueOf() - dayIndex * 86_400_000);
    const firstDay = new Date(monday.valueOf() + (academicProgram === "weekend" ? 5 : 0) * 86_400_000);
    const count = academicProgram === "weekend" ? 2 : 5;
    const table = $("scheduleTable");
    table.replaceChildren();
    table.style.setProperty("--day-count", String(count));
    const colGroup = document.createElement("colgroup");
    const periodCol = document.createElement("col"); periodCol.className = "period-column";
    colGroup.append(periodCol);
    for (let day=0;day<count;day++) colGroup.append(document.createElement("col"));
    table.append(colGroup);
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const first = document.createElement("th");
    first.scope = "col";
    first.textContent = "";
    first.setAttribute("aria-label", "節次");
    headRow.append(first);
    for (let day = 0; day < count; day++) {
      const date = new Date(firstDay.valueOf() + day * 86_400_000);
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = WEEKDAY[date.getUTCDay()];
      if (date.getTime() === today.getTime()) th.classList.add("today");
      const small = document.createElement("small");
      small.textContent = String(date.getUTCMonth() + 1).padStart(2, "0") + "/" +
        String(date.getUTCDate()).padStart(2, "0");
      th.append(small);
      headRow.append(th);
    }
    thead.append(headRow);
    const tbody = document.createElement("tbody");
    const activePeriods = academicProgram === "evening" ? EVENING_PERIODS : PERIODS;
    const offset = academicProgram === "weekend" ? 5 : 0;
    const nowMinutes = parts.hour * 60 + parts.minute;
    const minutes = val => { const [h,m] = val.split(":").map(Number); return h*60+m; };
    const courseKeys = Object.keys(COURSES);
    const activePeriodIndices = activePeriods.map((_,i)=>i).filter(i=>courseKeys.some(k=>Number(k.split("-")[1])===i));
    const nextPeriod = activePeriodIndices.find(i=>COURSES[(dayIndex-offset)+"-"+i] && minutes(activePeriods[i][0])>nowMinutes);
    activePeriods.forEach(([start, end], period) => {
      if (!activePeriodIndices.includes(period)) return;
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = String(period + 1);
      const time = document.createElement("small");
      time.className = "schedule-time";
      time.textContent = start;
      th.title = "第 " + (period+1) + " 節 " + start + "–" + end;
      th.append(time);
      tr.append(th);
      for (let day = 0; day < count; day++) {
        const td = document.createElement("td");
        if(day + offset === dayIndex) td.classList.add("today");
        const course = COURSES[day + "-" + period];
        if (course) {
          const block = document.createElement("div");
          block.className = "course schedule-block";
          const courseDay=day+offset;
          const startMinutes=minutes(start), endMinutes=minutes(end);
          const now=courseDay===dayIndex && nowMinutes>=startMinutes && nowMinutes<=endMinutes;
          const past=courseDay<dayIndex || courseDay===dayIndex && nowMinutes>endMinutes;
          if(now) block.dataset.state="now";
          else if(past) block.dataset.state="past";
          else if(courseDay===dayIndex&&period===nextPeriod) block.dataset.state="next";
          const tones=["--primary","--accent","--secondary","--course-blue","--course-green"];
          const toneIndex=Array.from(course[0]).reduce((sum,ch)=>sum+ch.codePointAt(0),0)%tones.length;
          block.style.setProperty("--block-accent","var("+tones[toneIndex]+")");
          block.title=course.join(" · ")+" · "+start+"–"+end;
          const title = document.createElement("strong");
          title.textContent = course[0];
          const detail = document.createElement("small");
          detail.className = "schedule-block-meta";
          detail.textContent = course[1].split(" · ")[0];
          block.append(title, detail);
          td.append(block);
        }
        tr.append(td);
      }
      tbody.append(tr);
    });
    table.append(thead, tbody);
    const scroller = table.parentElement;
    if (window.matchMedia("(max-width: 639px)").matches && dayIndex>=offset && dayIndex<offset+count) {
      scroller.scrollLeft = (dayIndex-offset)*104;
    }
    const label = { day: "日間部", evening: "進修部夜間班", weekend: "進修部假日班" }[academicProgram];
    $("scheduleMeta").textContent = label + " · 示範資料 · 更新 " + taipeiClock() + "（台灣時間）";
    // Feed the shared live tiles the same sample blocks, in Monday-based days.
    const blocks = Object.entries(COURSES).map(([key, [name, detail]]) => {
      const [day, period] = key.split("-").map(Number);
      const [room = "", teacher = ""] = String(detail).split(" · ");
      const slot = activePeriods[period] || PERIODS[0];
      return { dayIndex: day + offset, name, room, teacher,
        startTime: slot[0], endTime: slot[1] };
    });
    document.dispatchEvent(new CustomEvent("nutc:schedule", { detail: { blocks, today: dayIndex } }));
    document.dispatchEvent(new CustomEvent("nutc:absences", { detail: { total: 1, summary: { 事假: 1 } } }));
  }

  function refreshButton(button, callback) {
    if (button.disabled) return;
    button.disabled = true;
    button.classList.add("is-loading");
    setTimeout(() => {
      callback();
      button.disabled = false;
      button.classList.remove("is-loading");
      toast("示範資料已重新整理");
    }, 650);
  }
  $("refreshSchedule").addEventListener("click", (event) => refreshButton(event.currentTarget, buildSchedule));
  $("refreshAbsence").addEventListener("click", (event) => refreshButton(event.currentTarget, () => {
    $("absenceMeta").textContent = "模擬統計 · 更新 " + taipeiClock() + "（台灣時間）";
  }));

  function syncDemoRange(input) {
    if (!input) return;
    input.style.setProperty("--attr-min", input.min || "0");
    input.style.setProperty("--attr-max", input.max || "100");
    input.style.setProperty("--control-value", input.value || "0");
  }
  const demoCards = Array.from(document.querySelectorAll("#settingsDialog details.settings-card"));
  function resetDemoSettingsCards() {
    for (const card of demoCards) {
      card.open = card.id === "demoCardTheme";
    }
  }

  function applyAppearance() {
    document.documentElement.style.setProperty("--brightness", String(state.brightness / 100));
    $("brightness").value = String(state.brightness);
    $("brightnessValue").textContent = state.brightness + "%";
    syncDemoRange($("brightness"));
    // 100% matches the dashboard's strongest background blur.
    document.documentElement.style.setProperty("--bg-blur", (state.blur / 100) * 24 + "px");
    $("backgroundBlur").value = String(state.blur);
    $("backgroundBlurValue").textContent = state.blur + "%";
    syncDemoRange($("backgroundBlur"));
    $("motionToggle").checked = state.motion;
    const summaryBg = $("demoSummaryBackground");
    if (summaryBg) summaryBg.textContent = state.brightness + "% · 模糊 " + state.blur + "%";
  }
  $("settingsButton").addEventListener("click", () => {
    if ($("settingsDialog").open) return;
    settingsSnapshot = {brightness:state.brightness,blur:state.blur,motion:state.motion};
    resetDemoSettingsCards();
    window.NutcDemoFeatures?.beginSettings();
    applyAppearance();
    openDialog("settingsDialog");
  });
  $("brightness").addEventListener("input", (event) => {
    state.brightness = Number(event.target.value);
    applyAppearance();
    persist();
  });
  $("backgroundBlur").addEventListener("input", (event) => {
    state.blur = Number(event.target.value);
    applyAppearance();
    persist();
  });
  $("motionToggle").addEventListener("change", (event) => {
    state.motion = event.target.checked;
    persist();
    updateParallax();
  });
  $("resetAppearance").addEventListener("click", () => {
    state.brightness = 100;
    state.blur = 0;
    state.motion = true;
    applyAppearance();
    persist();
    updateParallax();
    toast("已預覽預設外觀，套用設定後儲存");
  });

  $("demoThemeApply").addEventListener("click", () => {
    if (!settingsSnapshot || $("demoThemeApply").disabled) return;
    settingsSnapshot = null;
    persist();
    window.NutcDemoFeatures?.applySettings();
    $("settingsDialog").close();
    toast("設定已儲存在此瀏覽器");
  });
  function cancelThemeDraft() {
    if(!settingsSnapshot)return;
    Object.assign(state, settingsSnapshot);
    settingsSnapshot=null;
    applyAppearance();updateParallax();
    window.NutcDemoFeatures?.cancelSettings();
  }
  $("settingsDialog").addEventListener("cancel",event=>{
    event.preventDefault();cancelThemeDraft();$("settingsDialog").close();
  });
  $("settingsDialog").addEventListener("click",event=>{
    if(event.target===$("settingsDialog")){cancelThemeDraft();$("settingsDialog").close();}
  });
  $("settingsDialog").addEventListener("close",()=>{if(!$("settingsDialog").open)cancelThemeDraft();});


  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let scheduled = false;
  function updateParallax() {
    if (!state.motion || reducedMotion.matches) {
      document.documentElement.style.setProperty("--scroll-shift", "0px");
      return;
    }
    const available = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const progress = available > 0 ? Math.min(1, Math.max(0, window.scrollY / available)) : 0.5;
    document.documentElement.style.setProperty("--scroll-shift", ((progress - .5) * 120).toFixed(1) + "px");
  }
  window.addEventListener("scroll", () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      updateParallax();
    });
  }, { passive: true });
  window.addEventListener("resize", updateParallax);
  if (reducedMotion.addEventListener) reducedMotion.addEventListener("change", updateParallax);

  window.NutcDemo = {
    setAcademicProgram(program) {
      if (!["day", "evening", "weekend"].includes(program)) return;
      academicProgram = program;
      COURSES = program === "evening" ? EVENING_COURSES
        : program === "weekend" ? WEEKEND_COURSES : DAY_COURSES;
      buildSchedule();
    },
    refreshSchedule: buildSchedule,
  };

  let demoModulesExpanded = false;
  function buildDemoServiceNode(item, { isPinned, canUnpin }) {
    const card = createDashboardModuleCard({
      tag: item.demoHref ? "a" : "button", accent: "var(--primary)",
      iconName: item.icon, titleText: item.name, descriptionText: item.subtitle,
    });
    if (item.demoHref) card.href = item.demoHref;
    card.dataset.service = item.id;
    if (!demoModulesExpanded) return card;

    const slot = document.createElement("div");
    slot.className = "module-tile-slot";
    const pin = document.createElement("button");
    pin.type = "button";
    pin.className = "module-pin-btn";
    pin.setAttribute("aria-pressed", String(isPinned));
    pin.disabled = isPinned && !canUnpin;
    const label = isPinned
      ? (canUnpin ? "取消釘選 " + item.name : "至少需保留一個常用系統")
      : "釘選 " + item.name + " 到常用系統";
    pin.setAttribute("aria-label", label);
    pin.title = label;
    pin.append(svg("pin"));
    pin.addEventListener("click", () => {
      if (isPinned && state.pinnedServices.length <= 1) return;
      state.pinnedServices = isPinned
        ? state.pinnedServices.filter((id) => id !== item.id)
        : [...state.pinnedServices, item.id];
      persist();
      renderDemoModules();
    });
    slot.append(card, pin);
    return slot;
  }

  function renderDemoModules() {
    const section = $("demoServicesSection");
    const primary = $("demoPrimaryModules");
    const more = $("demoMoreModules");
    const toggle = $("toggleDemoModules");
    const label = $("toggleDemoModulesLabel");
    const icon = $("toggleDemoModulesIcon");
    if (!primary || !more || !toggle) return;

    const pinnedSet = new Set(state.pinnedServices);
    const pinnedItems = state.pinnedServices.map((id) => SERVICES[id]).filter(Boolean);
    const unpinnedItems = DEMO_SERVICE_LIST.filter((item) => !pinnedSet.has(item.id));
    const canUnpin = pinnedItems.length > 1;

    section?.classList.toggle("modules-expanded", demoModulesExpanded);
    toggle.setAttribute("aria-expanded", String(demoModulesExpanded));
    if (label) {
      label.textContent = demoModulesExpanded
        ? (unpinnedItems.length ? "收合" : "完成")
        : (unpinnedItems.length ? `顯示全部 (${DEMO_SERVICE_LIST.length})` : "編輯釘選");
    }
    if (icon) {
      icon.replaceChildren(svg(demoModulesExpanded ? "chevron-up" : "chevron-down"));
    }

    primary.replaceChildren(
      ...pinnedItems.map((item) => buildDemoServiceNode(item, { isPinned: true, canUnpin })),
    );

    const showMore = demoModulesExpanded && unpinnedItems.length > 0;
    more.hidden = !showMore;
    more.replaceChildren(
      ...(showMore
        ? unpinnedItems.map((item) => buildDemoServiceNode(item, { isPinned: false, canUnpin }))
        : []),
    );
    window.NutcIcons.render(section || document);
  }

  $("toggleDemoModules")?.addEventListener("click", () => {
    demoModulesExpanded = !demoModulesExpanded;
    renderDemoModules();
  });

  renderDemoModules();
  renderShortcuts();
  buildSchedule();
  applyAppearance();
  updateParallax();
})();